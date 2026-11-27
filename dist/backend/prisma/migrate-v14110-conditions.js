/**
 * v1.4.1.10 一次性数据迁移：条件判断从 reg_entries 归并到 reg_trackers
 *
 * 背景：v1.4.1.4 起，登记提交页的条件既写进条目、又在每条登记上存一份快照。
 * v1.4.1.10 起条件只属于条目，这里把历史快照搬回去并清空登记表那一列。
 *
 * 口径：
 *   · 同一条目下有多条带条件的登记时，取「最近更新」的那条（v1.4.1.9 之后
 *     只有首次创建能设条件，越新越接近当前意图）；
 *   · 条目本身已有条件时不动它，只清空登记快照（以条目为准）。
 * 幂等：清空过的登记不会再被处理。
 */
const { PrismaClient } = require('@prisma/client');
const p = new PrismaClient();

const parse = (s) => {
  try {
    const a = JSON.parse(s || '[]');
    return Array.isArray(a) ? a : [];
  } catch (e) {
    return [];
  }
};

(async () => {
  const rows = await p.regEntry.findMany({
    select: { id: true, trackerId: true, conditions: true, updatedAt: true },
    orderBy: { updatedAt: 'desc' },
  });
  const dirty = rows.filter((r) => parse(r.conditions).length > 0);
  console.log('带条件快照的登记 =', dirty.length);

  /* 按条目分组，组内已按 updatedAt 倒序 —— 第一条就是最新的 */
  const byTracker = new Map();
  for (const r of dirty) {
    if (!byTracker.has(r.trackerId)) byTracker.set(r.trackerId, []);
    byTracker.get(r.trackerId).push(r);
  }

  let promoted = 0;
  let cleared = 0;
  for (const [trackerId, list] of byTracker) {
    const t = await p.regTracker.findUnique({ where: { id: trackerId }, select: { name: true, conditions: true } });
    if (!t) {
      console.log('  ! 条目已不存在，跳过', trackerId);
      continue;
    }
    const trackerConds = parse(t.conditions);
    if (!trackerConds.length) {
      const rules = parse(list[0].conditions);
      await p.regTracker.update({ where: { id: trackerId }, data: { conditions: JSON.stringify(rules) } });
      promoted += 1;
      console.log(`  + 条目「${t.name}」写入 ${rules.length} 条条件（来自登记 ${list[0].id}）`);
    } else {
      console.log(`  = 条目「${t.name}」已有 ${trackerConds.length} 条条件，保留条目值`);
    }
    const res = await p.regEntry.updateMany({
      where: { id: { in: list.map((r) => r.id) } },
      data: { conditions: '[]' },
    });
    cleared += res.count;
  }

  console.log(`完成：写入条目 ${promoted} 个，清空登记快照 ${cleared} 条`);

  /* 自检 */
  const left = await p.regEntry.findMany({ select: { id: true, conditions: true } });
  const leftDirty = left.filter((r) => parse(r.conditions).length > 0);
  console.log('残留带快照的登记 =', leftDirty.length);
  await p.$disconnect();
})().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
