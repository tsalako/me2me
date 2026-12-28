// Filters are { visibility, hearted, tag }; leave out the ones that are off.
export function topicPath(topic, mode = "live", { visibility, hearted, tag } = {}) {
  let path = `/t/${topic.id}-${topic.slug}?mode=${encodeURIComponent(mode)}`;
  if (visibility) path += `&visibility=${encodeURIComponent(visibility)}`;
  if (hearted) path += "&hearted=1";
  if (tag) path += `&tag=${encodeURIComponent(tag)}`;
  return path;
}

export function parseTopicId(idAndSlug) {
  const match = String(idAndSlug || "").match(/^([0-9a-fA-F-]{36})(?:-.+)?$/);
  return match ? match[1] : null;
}
