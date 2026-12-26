import { prisma } from "./prisma.js";

// Tag names used in each topic, most used first. Includes tags on private
// posts, so only show the result to the topics' owner.
export async function tagNamesByTopic(topicIds) {
  const rows = await prisma.$queryRaw`
    SELECT e."topicId", t."name"
    FROM "EntryTag" et
    JOIN "Entry" e ON e."id" = et."entryId"
    JOIN "Tag" t ON t."id" = et."tagId"
    WHERE e."topicId" = ANY(${topicIds})
    GROUP BY e."topicId", t."id"
    ORDER BY COUNT(*) DESC, t."name"
  `;

  const byTopic = Object.fromEntries(topicIds.map((id) => [id, []]));
  for (const row of rows) byTopic[row.topicId].push(row.name);
  return byTopic;
}
