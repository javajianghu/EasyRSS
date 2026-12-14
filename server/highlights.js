/**
 * 「昨日值得关注」评分（本地计算，不上传任何数据）：
 * - 用户星标过的订阅源（强偏好信号）
 * - 最近 30 天阅读频率（阅读习惯）
 * - 昨日更新量适中的源（稀有更新更值得关注）
 * - 内容完整度与配图（内容质量）
 * - 发布时间越新越靠前
 * 分数 >= 阈值才入选，最多 max 条；同分按时间倒序。
 */
export function computeHighlights(db, { max = 10, threshold = 4 } = {}) {
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  start.setDate(start.getDate() - 1);
  const s = start.getTime();
  const e = s + 86400000;

  const rows = db
    .prepare(
      `SELECT a.id, a.title, a.excerpt, a.image, a.link, a.published_at, a.content_html, a.feed_id,
              f.title AS feed_title
       FROM articles a JOIN feeds f ON f.id = a.feed_id
       WHERE a.published_at >= ? AND a.published_at < ?`
    )
    .all(s, e);
  if (!rows.length) return [];

  const since30 = Date.now() - 30 * 86400000;
  const starByFeed = new Map(
    db.prepare('SELECT feed_id, COUNT(*) c FROM articles WHERE starred = 1 GROUP BY feed_id').all().map((r) => [r.feed_id, r.c])
  );
  const readByFeed = new Map(
    db.prepare('SELECT feed_id, COUNT(*) c FROM articles WHERE read_at IS NOT NULL AND read_at > ? GROUP BY feed_id').all(since30).map((r) => [r.feed_id, r.c])
  );
  const countByFeed = new Map(rows.reduce((m, r) => m.set(r.feed_id, (m.get(r.feed_id) || 0) + 1), new Map()));

  const scored = rows.map((r) => {
    const reasons = [];
    let score = 0;
    const stars = starByFeed.get(r.feed_id) || 0;
    if (stars > 0) {
      score += Math.min(6, stars * 2);
      reasons.push('星标来源');
    }
    const reads = readByFeed.get(r.feed_id) || 0;
    if (reads > 0) {
      score += Math.min(3, Math.log2(1 + reads));
      reasons.push('常读来源');
    }
    const count = countByFeed.get(r.feed_id) || 1;
    if (count <= 3) {
      score += 2;
      reasons.push('稀有更新');
    } else if (count <= 8) {
      score += 1;
    }
    const textLen = (r.content_html || '').replace(/<[^>]*>/g, '').length;
    if (textLen > 800) {
      score += 1;
      reasons.push('深度内容');
    }
    if (r.image) score += 1;
    score += (12 - new Date(r.published_at).getHours()) / 12;

    return { ...r, score, reasons };
  });

  return scored
    .filter((r) => r.score >= threshold)
    .sort((a, b) => b.score - a.score || b.published_at - a.published_at)
    .slice(0, max)
    .map((r) => ({
      id: r.id,
      title: r.title,
      excerpt: r.excerpt,
      image: r.image,
      link: r.link,
      publishedAt: r.published_at,
      feedId: r.feed_id,
      feedTitle: r.feed_title,
      reasons: r.reasons.slice(0, 3),
    }));
}