import express from "express";
import { requireAuth } from "../middleware/requireAuth.js";
import { prisma } from "../utils/prisma.js";
import { parseTopicId, topicPath } from "../utils/topicUrl.js";
import { APP_TIMEZONE, formatDateTime, formatDayHeading, todayDateInput } from "../utils/time.js";
import { tagNamesByTopic } from "../utils/topicTags.js";
import { slugify } from "../utils/slugify.js";
import { decryptContent } from "../utils/crypto.js";
import { renderMarkdown } from "../utils/markdown.js";

const router = express.Router();

function decorateEntry(entry, mode) {
  const content = decryptContent(entry);
  const isEdited =
    entry.updatedAt &&
    entry.createdAt &&
    new Date(entry.updatedAt).getTime() - new Date(entry.createdAt).getTime() > 1000;

  return {
    ...entry,
    content,
    renderedContent: renderMarkdown(content),
    createdAtLabel: mode === "live" ? formatDateTime(entry.createdAt) : null,
    isEdited,
    tags: (entry.entryTags || []).map((et) => ({
      id: et.tag.id,
      name: et.tag.name,
      slug: et.tag.slug,
    })),
  };
}

function groupMinuteEntries(entries) {
  const map = new Map();

  for (const entry of entries) {
    const key = entry.entryDate ? new Date(entry.entryDate).toISOString() : "undated";

    if (!map.has(key)) {
      map.set(key, {
        key,
        label: entry.entryDate ? formatDayHeading(entry.entryDate) : "Undated",
        entries: [],
      });
    }

    map.get(key).entries.push(decorateEntry(entry, "minutes"));
  }

  return Array.from(map.values()).sort((a, b) => a.key.localeCompare(b.key));
}

router.get("/", async (req, res, next) => {
  try {
    if (!req.currentUser) {
      return res.render("landing", {
        googleClientId: process.env.GOOGLE_CLIENT_ID,
        appName: "me2me",
      });
    }

    const topics = await prisma.topic.findMany({
      where: { ownerId: req.currentUser.id },
      orderBy: [{ updatedAt: "desc" }, { createdAt: "desc" }],
    });

    res.render("home", {
      appName: "me2me",
      topics,
      topicPath,
      googleClientId: process.env.GOOGLE_CLIENT_ID,
    });
  } catch (err) {
    next(err);
  }
});

router.get("/quick", requireAuth, async (req, res, next) => {
  try {
    const [topics, lastEntry] = await Promise.all([
      prisma.topic.findMany({
        where: { ownerId: req.currentUser.id },
        orderBy: [{ updatedAt: "desc" }, { createdAt: "desc" }],
      }),
      // The topic last posted to. topic.updatedAt won't do: edits, deletes and
      // bulk changes bump it too.
      prisma.entry.findFirst({
        where: {
          createdById: req.currentUser.id,
          topic: { ownerId: req.currentUser.id },
          // Live posts can be re-dated into the future; don't let one stick.
          createdAt: { lte: new Date() },
        },
        orderBy: { createdAt: "desc" },
        select: { topicId: true },
      }),
    ]);

    res.render("quick", {
      appName: "me2me",
      topics,
      topicTags: await tagNamesByTopic(topics.map((topic) => topic.id)),
      selectedTopicId: lastEntry?.topicId || topics[0]?.id,
      timeZone: APP_TIMEZONE,
      todayDateInput: todayDateInput(),
    });
  } catch (err) {
    next(err);
  }
});

router.get("/t/:idAndSlug", async (req, res, next) => {
  try {
    const topicId = parseTopicId(req.params.idAndSlug);
    if (!topicId) return res.status(404).send("Topic not found.");

    if (!req.currentUser) {
      req.session.returnTo = req.originalUrl;
      return res.render("landing", {
        googleClientId: process.env.GOOGLE_CLIENT_ID,
        appName: "me2me",
        message: "Sign in to view this shared topic.",
      });
    }

    const mode = req.query.mode === "minutes" ? "minutes" : "live";
    const activeTagSlug = String(req.query.tag || "").trim().toLowerCase();

    const topic = await prisma.topic.findUnique({
      where: { id: topicId },
      include: { owner: true },
    });

    if (!topic) return res.status(404).send("Topic not found.");

    const isOwner = topic.ownerId === req.currentUser.id;

    const filters = {
      // Visitors only ever see public posts, so this one is just for owners.
      visibility:
        isOwner && ["public", "private"].includes(req.query.visibility)
          ? req.query.visibility
          : undefined,
      hearted: req.query.hearted === "1" || undefined,
      tag: activeTagSlug || undefined,
    };

    // Everything this person may see in this mode, before any filters.
    const visibleEntries = {
      topicId: topic.id,
      mode,
      ...(isOwner ? {} : { visibility: "public" }),
    };

    const where = {
      ...visibleEntries,
      ...(filters.visibility ? { visibility: filters.visibility } : {}),
      // For owners, hearted by anyone. For visitors, hearted by them.
      ...(filters.hearted
        ? { hearts: { some: isOwner ? {} : { userId: req.currentUser.id } } }
        : {}),
      ...(activeTagSlug
        ? {
            entryTags: {
              some: {
                tag: {
                  slug: activeTagSlug,
                  ownerId: topic.ownerId,
                },
              },
            },
          }
        : {}),
    };

    const dbEntries = await prisma.entry.findMany({
      where,
      include: {
        entryTags: {
          include: {
            tag: true,
          },
          orderBy: {
            tag: { name: "asc" },
          },
        },
        // Owners get the count; visitors only learn about their own heart.
        ...(isOwner
          ? { _count: { select: { hearts: true } } }
          : { hearts: { where: { userId: req.currentUser.id } } }),
      },
      orderBy:
        mode === "live"
          ? [{ createdAt: "asc" }]
          : [{ entryDate: "asc" }, { createdAt: "asc" }],
    });

    const availableTags = await prisma.tag.findMany({
      where: {
        ownerId: topic.ownerId,
        entryTags: {
          some: {
            entry: visibleEntries,
          },
        },
      },
      orderBy: { name: "asc" },
    });

    const canonicalSlug = slugify(topic.title);
    if (topic.slug !== canonicalSlug) {
      await prisma.topic.update({
        where: { id: topic.id },
        data: { slug: canonicalSlug },
      });
      topic.slug = canonicalSlug;
    }

    const expectedCurrentPath = topicPath(topic, mode, filters);

    if (`${req.path}${req.url.includes("?") ? req.url.slice(req.url.indexOf("?")) : ""}` !== expectedCurrentPath) {
      return res.redirect(expectedCurrentPath);
    }

    const ownerTopics = isOwner
      ? await prisma.topic.findMany({
          where: { ownerId: req.currentUser.id },
          orderBy: [{ updatedAt: "desc" }, { createdAt: "desc" }],
        })
      : [];

    const liveEntries =
      mode === "live" ? dbEntries.map((entry) => decorateEntry(entry, "live")) : [];

    const minuteGroups =
      mode === "minutes" ? groupMinuteEntries(dbEntries) : [];

    res.render("topic", {
      appName: "me2me",
      googleClientId: process.env.GOOGLE_CLIENT_ID,
      topic,
      mode,
      isOwner,
      ownerTopics,
      liveEntries,
      minuteGroups,
      availableTags,
      postCount: isOwner ? await prisma.entry.count({ where: { topicId: topic.id } }) : 0,
      tagSuggestions: isOwner ? (await tagNamesByTopic([topic.id]))[topic.id] : [],
      filters,
      activeTagName:
        availableTags.find((tag) => tag.slug === filters.tag)?.name || filters.tag,
      hasPosts: (await prisma.entry.count({ where: visibleEntries })) > 0,
      topicPath,
      todayDateInput: todayDateInput(),
    });
  } catch (err) {
    next(err);
  }
});

export default router;
