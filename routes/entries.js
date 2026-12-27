import express from "express";
import { prisma } from "../utils/prisma.js";
import { formatDateTime } from "../utils/time.js";
import { encryptContent, decryptContent } from "../utils/crypto.js";
import { renderMarkdown } from "../utils/markdown.js";
import { parseTagsInput } from "../utils/tags.js";

const router = express.Router();

class MissingEntriesError extends Error {}

function isEdited(entry) {
  return (
    entry.updatedAt &&
    entry.createdAt &&
    new Date(entry.updatedAt).getTime() - new Date(entry.createdAt).getTime() > 1000
  );
}

function serializeEntry(entry, mode) {
  const content = decryptContent(entry);

  return {
    ...entry,
    content,
    renderedContent: renderMarkdown(content),
    createdAtLabel: mode === "live" ? formatDateTime(entry.createdAt) : null,
    isEdited: isEdited(entry),
    tags: (entry.entryTags || []).map((et) => ({
      id: et.tag.id,
      name: et.tag.name,
      slug: et.tag.slug,
    })),
  };
}

async function upsertTagsForOwner(ownerId, tags) {
  const results = [];

  for (const tag of tags) {
    const record = await prisma.tag.upsert({
      where: {
        ownerId_slug: {
          ownerId,
          slug: tag.slug,
        },
      },
      update: {
        name: tag.name,
      },
      create: {
        ownerId,
        name: tag.name,
        slug: tag.slug,
      },
    });

    results.push(record);
  }

  return results;
}

router.post("/api/topics/:topicId/entries", async (req, res, next) => {
  try {
    if (!req.currentUser) {
      return res.status(401).json({ error: "Sign in required." });
    }

    const topic = await prisma.topic.findUnique({
      where: { id: req.params.topicId },
    });

    if (!topic) {
      return res.status(404).json({ error: "Topic not found." });
    }

    if (topic.ownerId !== req.currentUser.id) {
      return res.status(403).json({ error: "Only the topic owner can post." });
    }

    const content = String(req.body.content || "").trim();
    const mode = req.body.mode === "minutes" ? "minutes" : "live";
    const visibility = req.body.visibility === "private" ? "private" : "public";
    const tags = parseTagsInput(req.body.tags);

    let entryDate = null;
    if (mode === "minutes" && req.body.entryDate) {
      entryDate = new Date(`${req.body.entryDate}T12:00:00.000Z`);
    }

    if (!content) {
      return res.status(400).json({ error: "Post content is required." });
    }

    const encrypted = encryptContent(content);
    const tagRecords = await upsertTagsForOwner(req.currentUser.id, tags);

    const entry = await prisma.entry.create({
      data: {
        topicId: topic.id,
        createdById: req.currentUser.id,
        mode,
        visibility,
        entryDate,
        ...encrypted,
        entryTags: {
          create: tagRecords.map((tag) => ({
            tagId: tag.id,
          })),
        },
      },
      include: {
        entryTags: {
          include: {
            tag: true,
          },
        },
      },
    });

    await prisma.topic.update({
      where: { id: topic.id },
      data: { updatedAt: new Date() },
    });

    res.json({
      ok: true,
      entry: serializeEntry(entry, mode),
    });
  } catch (err) {
    next(err);
  }
});

router.patch("/api/topics/:topicId/entries/visibility", async (req, res, next) => {
  try {
    if (!req.currentUser) {
      return res.status(401).json({ error: "Sign in required." });
    }

    const topic = await prisma.topic.findUnique({
      where: { id: req.params.topicId },
    });

    if (!topic) {
      return res.status(404).json({ error: "Topic not found." });
    }

    if (topic.ownerId !== req.currentUser.id) {
      return res.status(403).json({ error: "Only the topic owner can edit." });
    }

    // Never fall back to a default here: a bad value must not publish posts.
    const { visibility, entryIds } = req.body;
    if (visibility !== "public" && visibility !== "private") {
      return res.status(400).json({ error: "Visibility must be public or private." });
    }

    if (
      !Array.isArray(entryIds) ||
      !entryIds.length ||
      !entryIds.every((id) => typeof id === "string")
    ) {
      return res.status(400).json({ error: "Select at least one post." });
    }

    const ids = [...new Set(entryIds)];

    // Raw SQL so updatedAt is left alone; Prisma would bump it and every
    // post in the batch would show up as "edited".
    const allUpdated = await prisma
      .$transaction(async (tx) => {
        const count = await tx.$executeRaw`
          UPDATE "Entry"
          SET "visibility" = ${visibility}::"Visibility"
          WHERE "topicId" = ${topic.id} AND "id" = ANY(${ids})
        `;
        if (count !== ids.length) throw new MissingEntriesError();

        await tx.topic.update({
          where: { id: topic.id },
          data: { updatedAt: new Date() },
        });
        return true;
      })
      .catch((err) => {
        if (err instanceof MissingEntriesError) return false;
        throw err;
      });

    if (!allUpdated) {
      return res.status(409).json({
        error: "Some selected posts no longer exist. Nothing was changed. Reload and try again.",
      });
    }

    res.json({ ok: true, visibility, entryIds: ids });
  } catch (err) {
    next(err);
  }
});

router.patch("/api/entries/:entryId", async (req, res, next) => {
  try {
    if (!req.currentUser) {
      return res.status(401).json({ error: "Sign in required." });
    }

    const existing = await prisma.entry.findUnique({
      where: { id: req.params.entryId },
      include: { topic: true },
    });

    if (!existing) {
      return res.status(404).json({ error: "Entry not found." });
    }

    if (existing.topic.ownerId !== req.currentUser.id) {
      return res.status(403).json({ error: "Only the topic owner can edit." });
    }

    const content = String(req.body.content || "").trim();
    const visibility = req.body.visibility === "private" ? "private" : "public";
    const tags = parseTagsInput(req.body.tags);

    if (!content) {
      return res.status(400).json({ error: "Post content is required." });
    }

    const encrypted = encryptContent(content);
    const tagRecords = await upsertTagsForOwner(req.currentUser.id, tags);

    const data = {
      visibility,
      ...encrypted,
    };

    if (existing.mode === "minutes") {
      data.entryDate = req.body.entryDate
        ? new Date(`${req.body.entryDate}T12:00:00.000Z`)
        : null;
    }

    if (existing.mode === "live" && req.body.entryDate) {
      const oldCreatedAt = new Date(existing.createdAt);
      const newDate = new Date(`${req.body.entryDate}T00:00:00.000Z`);

      newDate.setUTCHours(
        oldCreatedAt.getUTCHours(),
        oldCreatedAt.getUTCMinutes(),
        oldCreatedAt.getUTCSeconds(),
        oldCreatedAt.getUTCMilliseconds()
      );

      data.createdAt = newDate;
    }

    const updated = await prisma.entry.update({
      where: { id: existing.id },
      data: {
        ...data,
        entryTags: {
          deleteMany: {},
          create: tagRecords.map((tag) => ({
            tagId: tag.id,
          })),
        },
      },
      include: {
        entryTags: {
          include: {
            tag: true,
          },
        },
      },
    });

    await prisma.topic.update({
      where: { id: existing.topicId },
      data: { updatedAt: new Date() },
    });

    res.json({
      ok: true,
      entry: serializeEntry(updated, existing.mode),
    });
  } catch (err) {
    next(err);
  }
});

router.delete("/api/entries/:entryId", async (req, res, next) => {
  try {
    if (!req.currentUser) {
      return res.status(401).json({ error: "Sign in required." });
    }

    const existing = await prisma.entry.findUnique({
      where: { id: req.params.entryId },
      include: { topic: true },
    });

    if (!existing) {
      return res.status(404).json({ error: "Entry not found." });
    }

    if (existing.topic.ownerId !== req.currentUser.id) {
      return res.status(403).json({ error: "Only the topic owner can delete." });
    }

    await prisma.entry.delete({
      where: { id: existing.id },
    });

    await prisma.topic.update({
      where: { id: existing.topicId },
      data: { updatedAt: new Date() },
    });

    res.json({ ok: true, entryId: existing.id });
  } catch (err) {
    next(err);
  }
});

// Finds a post the current user may heart, or answers the request and returns null.
async function findHeartableEntry(req, res) {
  if (!req.currentUser) {
    res.status(401).json({ error: "Sign in required." });
    return null;
  }

  const entry = await prisma.entry.findUnique({
    where: { id: req.params.entryId },
    include: { topic: true },
  });
  const isOwner = entry?.topic.ownerId === req.currentUser.id;

  // Same answer for private as for missing, so private posts stay hidden.
  if (!entry || (entry.visibility !== "public" && !isOwner)) {
    res.status(404).json({ error: "Entry not found." });
    return null;
  }

  if (isOwner) {
    res.status(403).json({ error: "You can't heart your own post." });
    return null;
  }

  return entry;
}

router.put("/api/entries/:entryId/heart", async (req, res, next) => {
  try {
    const entry = await findHeartableEntry(req, res);
    if (!entry) return;

    await prisma.heart.createMany({
      data: [{ entryId: entry.id, userId: req.currentUser.id }],
      skipDuplicates: true,
    });
    res.json({ ok: true, hearted: true });
  } catch (err) {
    next(err);
  }
});

router.delete("/api/entries/:entryId/heart", async (req, res, next) => {
  try {
    const entry = await findHeartableEntry(req, res);
    if (!entry) return;

    await prisma.heart.deleteMany({
      where: { entryId: entry.id, userId: req.currentUser.id },
    });
    res.json({ ok: true, hearted: false });
  } catch (err) {
    next(err);
  }
});

export default router;
