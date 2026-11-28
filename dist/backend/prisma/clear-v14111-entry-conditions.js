/**
 * v1.4.1.11 —— 彻底清除登记表（reg_entries）里的「条件判断」旧快照。
 *
 * 背景：
 *   v1.4.1.3 起，条件判断除了写在条目表 reg_trackers.conditions，还在每条登记
 *   reg_entries.conditions 里存了一份快照；v1.4.1.10 停止写入，读取端保留了一次
 *   「条目为空时回落快照」的兼容分支。v1.4.1.11 起读取端不再回落，本脚本负责把
 *   历史快照清干净，让判定结果**只由条目上的规则决定**。
 *
 * 做两件事（幂等，可重复执行）：
 *   1) 兜底归并：仍有非空快照、且对应条目本身没有规则时，把快照写回条目
 *      （避免「只清了数据、判定却丢了」）；
 *   2) 清空：把 reg_entries.conditions 全部写成 '[]'。
 *
 * 列本身不删 —— 旧版本镜像回滚时仍能正常读写，只是不再携带业务语义。
 *
 * 用法（在 backend 目录下）：
 *   node prisma/clear-v14111-entry-conditions.js
 */
const { PrismaClient } = require('@prisma/client');

const prisma = new PrismaClient();

function parse(text) {
  try {
    const arr = JSON.parse(text || '[]');
    return Array.isArray(arr) ? arr : [];
  } catch (e) {
    return [];
  }
}

(async () => {
  const rows = await prisma.regEntry.findMany({
    select: { id: true, trackerId: true, conditions: true },
  });

  const dirty = rows.filter((r) => parse(r.conditions).length > 0);
  console.log(`[clear] 登记总数 ${rows.length}，仍带旧快照 ${dirty.length} 条`);

  /* ① 兜底归并：条目上没规则时才把快照写过回去 */
  const merged = [];
  for (const r of dirty) {
    const tracker = await prisma.regTracker.findUnique({
      where: { id: r.trackerId },
      select: { id: true, name: true, conditions: true },
    });
    if (!tracker) continue;
    if (parse(tracker.conditions).length > 0) continue;
    await prisma.regTracker.update({
      where: { id: tracker.id },
      data: { conditions: r.conditions },
    });
    merged.push(`${tracker.name}(${tracker.id})`);
  }
  if (merged.length) console.log(`[clear] 已归并到条目 ${merged.length} 个：${merged.join(', ')}`);

  /* ② 清空登记表上的快照 */
  const res = await prisma.regEntry.updateMany({
    where: { NOT: { conditions: '[]' } },
    data: { conditions: '[]' },
  });
  console.log(`[clear] 已清空 ${res.count} 条登记的旧快照`);

  const left = (await prisma.regEntry.findMany({ select: { conditions: true } }))
    .filter((r) => parse(r.conditions).length > 0).length;
  console.log(`[clear] 复查：残留非空快照 ${left} 条`);

  await prisma.$disconnect();
})().catch(async (e) => {
  console.error('[clear] 失败：' + (e && e.message ? e.message : e));
  await prisma.$disconnect();
  process.exit(1);
});
