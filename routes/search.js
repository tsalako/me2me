import express from "express";
import { prisma } from "../utils/prisma.js";
import { searchEntries } from "../utils/search.js";
import { formatDateTime, formatDayHeading } from "../utils/time.js";
import { topicPath } from "../utils/topicUrl.js";

const router = express.Router();

const MAX_RESULTS = 50;
const MAX_QUERY_LENGTH = 200;

// POST, so that search words stay out of the address and any request logs.
router.post("/api/search", async (req, res, next) => {
  try {
    if (!req.currentUser) {
      return res.status(401).json({ error: "Sign in required." });
    }

    const query = String(req.body.query || "").trim().slice(0, MAX_QUERY_LENGTH);
    if (query.length < 2) {
      return res.status(400).json({ error: "Type at least 2 characters." });
    }

    const entries = await prisma.entry.findMany({
      where: { topic: { ownerId: req.currentUser.id } },
      select: {
        id: true,
        mode: true,
        visibility: true,
        createdAt: true,
        entryDate: true,
        contentCiphertext: true,
        contentIv: true,
        contentAuthTag: true,
        topic: { select: { id: true, title: true, slug: true } },
      },
    });

    const dateOf = (entry) => entry.entryDate || entry.createdAt;
    entries.sort((a, b) => dateOf(b) - dateOf(a));

    const { total, results } = searchEntries(entries, query, MAX_RESULTS);

    res.set("Cache-Control", "no-store");
    res.json({
      total,
      results: results.map(({ entry, snippet }) => ({
        path: `${topicPath(entry.topic, entry.mode)}#post-${entry.id}`,
        topicTitle: entry.topic.title,
        modeLabel: entry.mode === "live" ? "live thread" : "minutes",
        dateLabel:
          entry.mode === "live"
            ? formatDateTime(entry.createdAt)
            : entry.entryDate
              ? formatDayHeading(entry.entryDate)
              : "Undated",
        visibility: entry.visibility,
        snippet,
      })),
    });
  } catch (err) {
    next(err);
  }
});

export default router;
