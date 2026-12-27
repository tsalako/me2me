import { encryptContent } from "../utils/crypto.js";
import { slugify } from "../utils/slugify.js";

const DAY = 24 * 60 * 60 * 1000;

const mixedLive = [
  ["Started sketching the **garden box**. Thinking cedar, about 4ft long.", "public", ["garden"]],
  ["Note to self: ask the landlord before drilling into the fence.", "private", ["garden"]],
  ["Lumber list:\n\n- 4 cedar planks\n- deck screws\n- landscape fabric", "public", ["garden", "shopping"]],
  ["Spent more than I planned this month. Slow down.", "private", ["money"]],
  ["First tomatoes are in! See [this guide](https://example.com/tomatoes).", "public", ["garden"]],
  ["Not sure I even like tomatoes.", "private", []],
  ["Bike tune-up done. New chain, new pads.", "public", ["bike"]],
  ["> Measure twice, cut once\n\nCut once. Measured zero times.", "public", ["garden"]],
  ["Quote from the bike shop was too high, trying another one.", "private", ["bike", "money"]],
  ["Rode 20 miles today. Legs are done.", "public", ["bike"]],
];

const mixedMinutes = [
  ["Planned the weekend: garden first, bike second.", "public", ["garden"]],
  ["Budget check. Keep this one to myself.", "private", ["money"]],
  ["Finished the garden box.", "public", ["garden"]],
];

export async function seed(prisma) {
  const [owner, visitor] = await Promise.all(
    ["owner", "visitor"].map((role) =>
      prisma.user.create({
        data: {
          googleSub: `sandbox-${role}`,
          email: `${role}@example.test`,
          name: `Sandbox ${role}`,
        },
      })
    )
  );

  async function createTopic(user, title, live = [], minutes = []) {
    const topic = await prisma.topic.create({
      data: { ownerId: user.id, title, slug: slugify(title) },
    });

    for (const [mode, posts] of [["live", live], ["minutes", minutes]]) {
      for (const [i, [content, visibility, tags]] of posts.entries()) {
        const date = new Date(Date.now() - (posts.length - i) * DAY);
        await prisma.entry.create({
          data: {
            topicId: topic.id,
            createdById: user.id,
            mode,
            visibility,
            createdAt: date,
            updatedAt: date,
            entryDate:
              mode === "minutes"
                ? new Date(`${date.toISOString().slice(0, 10)}T12:00:00.000Z`)
                : null,
            ...encryptContent(content),
            entryTags: {
              create: tags.map((name) => ({
                tag: {
                  connectOrCreate: {
                    where: { ownerId_slug: { ownerId: user.id, slug: name } },
                    create: { ownerId: user.id, name, slug: name },
                  },
                },
              })),
            },
          },
        });
      }
    }
    return topic;
  }

  const longThread = Array.from({ length: 60 }, (_, i) => [
    `Reading note ${i + 1}: a made-up thought about a made-up book.`,
    i % 3 ? "public" : "private",
    i % 5 ? [] : ["favorites"],
  ]);

  const topics = {
    visitors: await createTopic(visitor, "Someone else's topic", [
      ["This belongs to the visitor.", "private", []],
    ]),
    empty: await createTopic(owner, "Empty topic"),
    long: await createTopic(owner, "Reading notes (60 posts)", longThread),
    mixed: await createTopic(owner, "Weekend projects", mixedLive, mixedMinutes),
  };

  // A few hearts: some posts with one, one post with two.
  const friend = await prisma.user.create({
    data: { googleSub: "sandbox-friend", email: "friend@example.test", name: "Sandbox friend" },
  });
  const hearted = await prisma.entry.findMany({
    where: { topicId: topics.mixed.id, mode: "live", visibility: "public" },
    orderBy: { createdAt: "desc" },
    take: 3,
  });
  await prisma.heart.createMany({
    data: [
      ...hearted.map((entry) => ({ entryId: entry.id, userId: friend.id })),
      { entryId: hearted[1].id, userId: visitor.id },
    ],
  });

  return { owner, visitor, friend, topics };
}
