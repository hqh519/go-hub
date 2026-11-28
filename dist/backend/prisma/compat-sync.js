#!/usr/bin/env node
/**
 * 数据库升级兼容脚本（v3.0.0）
 * ============================================================
 * 为什么需要它：
 *   `prisma db push` 在「新增唯一约束」时可能因为历史重复数据而失败，
 *   报 `A unique constraint covering the columns [...] will be added.
 *   If there are existing duplicate values, this will fail.`，
 *   并且要求加 `--accept-data-loss` 才肯继续。
 *
 *   典型例子（v3.0.0）：tags 的唯一约束从 `name` 单列改为 `name + instanceId`。
 *   老库里如果存在同名标签（历史版本某些路径没有唯一约束、或人工导入过数据），
 *   新约束就建不起来，容器直接启动失败。
 *
 * 做法：
 *   在 db push **之前**先跑一遍本脚本 —— 把重复行合并成一行并把关联数据
 *   （file_tags）重新指向保留下来的那一行，然后再让 db push 建唯一约束。
 *   全程只用原生 SQL，不依赖 Prisma Client 的模型定义，
 *   **可以在「旧结构」的库上安全运行**（列不存在会自动降级判断）。
 *
 * 用法：
 *   node prisma/compat-sync.js          # 执行（entrypoint 自动调用）
 *   node prisma/compat-sync.js --check  # 只报告会处理哪些重复，不改数据
 *
 * 退出码始终为 0（除非连接数据库失败）：兼容处理失败不应该阻塞启动，
 * 让随后的 db push 给出真正的错误信息。
 */
'use strict';

const crypto = require('node:crypto');

const CHECK_ONLY = process.argv.includes('--check');

/** 生成 25 位 cuid 风格 id（Prisma 的 @default(cuid()) 在数据库层没有默认值，原生插入必须自己给） */
function newId() {
  return 'c' + crypto.randomBytes(12).toString('hex');
}

function log(msg) {
  console.log(`[compat] ${msg}`);
}

async function main() {
  let prisma;
  try {
    const { PrismaClient } = require('@prisma/client');
    prisma = new PrismaClient();
  } catch (e) {
    log(`跳过：无法加载 @prisma/client（${e && e.message}）`);
    return;
  }

  const q = (sql, ...args) => prisma.$queryRawUnsafe(sql, ...args);

  try {
    // 连通性检查：连不上就别浪费时间（db push 会给出更完整的报错）
    await q('SELECT 1');
  } catch (e) {
    log(`跳过：数据库连接失败（${e && e.message ? String(e.message).split('\n')[0] : e}）`);
    await prisma.$disconnect().catch(() => {});
    return;
  }

  const tableExists = async (t) =>
    (await q('SELECT to_regclass($1) IS NOT NULL AS ok', `public.${t}`))[0].ok === true;
  const columnExists = async (t, c) =>
    (
      await q(
        'SELECT 1 FROM information_schema.columns WHERE table_schema=$1 AND table_name=$2 AND column_name=$3',
        'public',
        t,
        c,
      )
    ).length > 0;

  try {
    // ------------------------------------------------------------
    // 规则 1：tags 唯一约束（name[, instanceId][, type]）
    //   · 最旧结构（没有 instanceId 列）→ 按 name 合并
    //   · v3.0.0 结构 → 按 name + instanceId 合并
    //   · v1.0.3 结构（有 type 列）→ 按 name + instanceId + type 合并
    // 合并策略：保留「关联文件最多、创建最早」的那一行，其余行的 file_tags
    // 重新指向保留下来的行（重复关联忽略），随后删除多余标签行。
    // ------------------------------------------------------------
    if (await tableExists('tags')) {
      const hasInstance = await columnExists('tags', 'instanceId');
      const hasType = await columnExists('tags', 'type');
      const keyCols = ['name'];
      if (hasInstance) keyCols.push('"instanceId"');
      if (hasType) keyCols.push('type');
      const keyExpr = keyCols.join(', ');
      const keySelect = keyExpr;

      const groups = await q(
        `SELECT ${keySelect}, count(*)::int AS c
           FROM tags GROUP BY ${keyExpr} HAVING count(*) > 1 ORDER BY c DESC`,
      );

      if (groups.length === 0) {
        log('tags：无重复（唯一约束可安全创建）');
      } else {
        log(`tags：发现 ${groups.length} 组重复标签${CHECK_ONLY ? '（--check 模式，不改数据）' : '，开始合并'}`);
        for (const g of groups) {
          const conds = ['name = $1'];
          const args = [g.name];
          if (hasInstance) {
            args.push(g.instanceId);
            conds.push(`"instanceId" = $${args.length}`);
          }
          if (hasType) {
            args.push(g.type);
            conds.push(`type = $${args.length}`);
          }
          const where = conds.join(' AND ');
          const rows = await q(
            `SELECT t.id, t.metas,
                    (SELECT count(*)::int FROM file_tags ft WHERE ft."tagId" = t.id) AS refs,
                    t."createdAt"
               FROM tags t WHERE ${where}
              ORDER BY refs DESC, t."createdAt" ASC`,
            ...args,
          );
          if (rows.length < 2) continue;
          const [survivor, ...rest] = rows;
          log(`  · 「${g.name}」${rows.length} 行 → 保留 ${survivor.id}`);
          if (CHECK_ONLY) continue;

          // 保留下来的行如果 metas 是空对象，而其它行带内容（如备注），顺手继承一份
          if (!survivor.metas || survivor.metas === '{}') {
            const donor = rest.find((r) => r.metas && r.metas !== '{}');
            if (donor) {
              await prisma.$executeRawUnsafe(
                'UPDATE tags SET metas = $1 WHERE id = $2',
                donor.metas,
                survivor.id,
              );
            }
          }

          for (const r of rest) {
            await prisma.$executeRawUnsafe(
              `INSERT INTO file_tags (id, "fileId", "tagId", "createdAt")
               SELECT $1, ft."fileId", $2, ft."createdAt"
                 FROM file_tags ft
                WHERE ft."tagId" = $3
               ON CONFLICT ("fileId", "tagId") DO NOTHING`,
              newId(),
              survivor.id,
              r.id,
            );
            await prisma.$executeRawUnsafe('DELETE FROM file_tags WHERE "tagId" = $1', r.id);
            await prisma.$executeRawUnsafe('DELETE FROM tags WHERE id = $1', r.id);
          }
        }
      }
    } else {
      log('tags：表不存在（首次安装，跳过）');
    }

    // ------------------------------------------------------------
    // 规则 2：file_tags 重复关联（fileId + tagId）
    //   历史上有过手工导入数据的库可能残留重复行，会让唯一约束建不起来。
    // ------------------------------------------------------------
    if ((await tableExists('file_tags')) && (await tableExists('tags'))) {
      const dupLinks = await q(
        `SELECT count(*)::int AS c FROM (
           SELECT "fileId", "tagId" FROM file_tags GROUP BY 1,2 HAVING count(*) > 1
         ) x`,
      );
      const dupCount = dupLinks[0].c;
      if (dupCount === 0) {
        log('file_tags：无重复关联');
      } else {
        log(`file_tags：发现 ${dupCount} 组重复关联${CHECK_ONLY ? '（--check）' : '，保留最早一条'}`);
        if (!CHECK_ONLY) {
          await prisma.$executeRawUnsafe(
            `DELETE FROM file_tags a
              USING file_tags b
              WHERE a."fileId" = b."fileId"
                AND a."tagId" = b."tagId"
                AND a."createdAt" > b."createdAt"`,
          );
          await prisma.$executeRawUnsafe(
            `DELETE FROM file_tags a
              USING file_tags b
              WHERE a."fileId" = b."fileId"
                AND a."tagId" = b."tagId"
                AND a."createdAt" = b."createdAt"
                AND a.ctid > b.ctid`,
          );
        }
      }
    }

    // ------------------------------------------------------------
    // 规则 4：note_moments.title 独立成列（v1.1.3）
    //   之前瞬间标题存在 notes.metas 的 JSON 里（{"title":"…"}）。
    //   db push 会补出 title 列，但**不会**把老数据搬过去 ——
    //   所以在 db push 之前先建列 + 回填，避免升级后所有老瞬间标题变空。
    //   幂等：列已存在就只补「title 为空、metas 里有值」的行，重复跑无副作用。
    // ------------------------------------------------------------
    if ((await tableExists('note_moments')) && (await tableExists('notes'))) {
      const hasTitle = await columnExists('note_moments', 'title');
      if (!hasTitle) {
        log('note_moments：缺少 title 列，先建列（db push 随后会确认结构一致）');
        if (!CHECK_ONLY) {
          await prisma.$executeRawUnsafe(
            `ALTER TABLE note_moments ADD COLUMN IF NOT EXISTS title text NOT NULL DEFAULT ''`,
          );
        }
      }
      // 只在能读到 notes 表时回填；metas 用 JS 解析（不用 SQL 的 ::jsonb，
      // 历史上存在过手工写入的非法 JSON，一条坏数据不该让整条 UPDATE 失败）
      let rows = [];
      if (!hasTitle && CHECK_ONLY) {
        // --check 模式下不建列，此时列还不存在，查询必然报错 —— 直接跳过统计
        log('note_moments：title 列尚未创建（--check 模式，跳过回填统计）');
      } else try {
        rows = await q(
          `SELECT m."noteId", n.metas
             FROM note_moments m
             JOIN notes n ON n.id = m."noteId"
            WHERE m.title = '' AND n.metas LIKE '%title%'`,
        );
      } catch (e) {
        log(`note_moments：读取待回填数据失败（${e && e.message ? String(e.message).split('\n')[0] : e}）`);
      }
      if (!rows.length) {
        log('note_moments：无需回填标题');
      } else {
        log(`note_moments：${rows.length} 条瞬间的标题待回填${CHECK_ONLY ? '（--check 模式，不改数据）' : ''}`);
        if (!CHECK_ONLY) {
          let filled = 0;
          let bad = 0;
          for (const r of rows) {
            let title = '';
            try {
              const meta = JSON.parse(r.metas || '{}');
              title = String((meta && meta.title) || '').trim().slice(0, 80);
            } catch (e) {
              bad += 1;
              continue;
            }
            if (!title) continue;
            await prisma.$executeRawUnsafe('UPDATE note_moments SET title = $1 WHERE "noteId" = $2', title, r.noteId);
            filled += 1;
          }
          log(`note_moments：回填完成 ${filled} 条${bad ? `，跳过 ${bad} 条非法 JSON` : ''}`);
        }
      }
    } else {
      log('note_moments：表不存在（首次安装，跳过）');
    }

    // ------------------------------------------------------------
    // 规则 5：位置字典 locations（v1.4.1.4 建表，v1.4.1.5 加来源类型）
    //
    //   moment 的 note_moments.location、登记的 reg_entries.placeName 原来是各存一份
    //   自由文本；1.4.1.4 统一抽到 locations 字典，各处只留 locationId。
    //   db push 会**删掉**这两列，所以在它之前必须先把名称搬进字典并把 id 写回去，
    //   否则升级后所有历史地点/位置直接消失。
    //   1.4.1.5：字典加 type（moment / note / todo / article / register），
    //   唯一键从「名称+实例+账户」改成四列 —— 同一个地名在各模块各存一条，
    //   已有行按「谁在引用它」回填类型。
    //   幂等：列已不存在（已升级过）就跳过；表已存在就用 IF NOT EXISTS。
    // ------------------------------------------------------------
    if (!CHECK_ONLY) {
      if (!(await tableExists('locations'))) {
        log('locations：字典表不存在，先建表（db push 随后会确认结构一致）');
        await prisma.$executeRawUnsafe(
          `CREATE TABLE IF NOT EXISTS locations (
             id text PRIMARY KEY,
             name text NOT NULL,
             "instanceId" text NOT NULL DEFAULT '',
             scope text NOT NULL DEFAULT '',
             owner text NOT NULL DEFAULT '',
             type text NOT NULL DEFAULT '',
             metas text NOT NULL DEFAULT '{}',
             "createdAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
           )`,
        );
        await prisma.$executeRawUnsafe(
          `CREATE UNIQUE INDEX IF NOT EXISTS "locations_name_instanceId_scope_type_key"
             ON locations (name, "instanceId", scope, type)`,
        );
        await prisma.$executeRawUnsafe(
          `CREATE INDEX IF NOT EXISTS locations_instanceId_scope_idx ON locations ("instanceId", scope)`,
        );
      } else {
        // v1.4.1.5：老库补 type 列 → 回填 → 唯一键换成四列
        if (!(await columnExists('locations', 'type'))) {
          log('locations：补 type 列（来源类型 moment / note / todo / article / register）');
          await prisma.$executeRawUnsafe(`ALTER TABLE locations ADD COLUMN IF NOT EXISTS type text NOT NULL DEFAULT ''`);
        }
        // 回填口径：具体优先 —— 文章 → 登记 → 笔记（按 notes.kind 再分瞬间 / 记事）
        const known = ['articles', 'reg_entries', 'notes'];
        const alive = [];
        for (const t of known) if (await tableExists(t)) alive.push(t);
        if (alive.includes('articles') && (await columnExists('articles', 'locationId'))) {
          const hasType = await columnExists('articles', 'type');
          const todoCond = hasType ? `a.type = 'todo'` : `false`;
          await prisma
            .$executeRawUnsafe(
              `UPDATE locations l SET type = 'article'
                 WHERE l.type = '' AND EXISTS (
                   SELECT 1 FROM articles a WHERE a."locationId" = l.id AND NOT (${todoCond}))`,
            )
            .catch((e) => log(`locations：文章类型回填跳过（${String(e && e.message).split('\n')[0]}）`));
          await prisma
            .$executeRawUnsafe(
              `UPDATE locations l SET type = 'todo'
                 WHERE l.type = '' AND EXISTS (
                   SELECT 1 FROM articles a WHERE a."locationId" = l.id AND ${todoCond})`,
            )
            .catch((e) => log(`locations：待办类型回填跳过（${String(e && e.message).split('\n')[0]}）`));
        }
        if (alive.includes('reg_entries') && (await columnExists('reg_entries', 'locationId'))) {
          await prisma
            .$executeRawUnsafe(
              `UPDATE locations l SET type = 'register'
                 WHERE l.type = '' AND EXISTS (
                   SELECT 1 FROM reg_entries r WHERE r."locationId" = l.id)`,
            )
            .catch((e) => log(`locations：登记类型回填跳过（${String(e && e.message).split('\n')[0]}）`));
        }
        if (alive.includes('notes') && (await columnExists('notes', 'locationId'))) {
          const hasKind = await columnExists('notes', 'kind');
          const momentCond = hasKind ? `n.kind = 'moment'` : `true`;
          await prisma
            .$executeRawUnsafe(
              `UPDATE locations l SET type = 'moment'
                 WHERE l.type = '' AND EXISTS (
                   SELECT 1 FROM notes n WHERE n."locationId" = l.id AND ${momentCond})`,
            )
            .catch((e) => log(`locations：瞬间类型回填跳过（${String(e && e.message).split('\n')[0]}）`));
          await prisma
            .$executeRawUnsafe(
              `UPDATE locations l SET type = 'note'
                 WHERE l.type = '' AND EXISTS (
                   SELECT 1 FROM notes n WHERE n."locationId" = l.id AND NOT (${momentCond}))`,
            )
            .catch((e) => log(`locations：记事类型回填跳过（${String(e && e.message).split('\n')[0]}）`));
        }
        const untyped = await q(`SELECT count(*)::int AS n FROM locations WHERE type = ''`).catch(() => [{ n: 0 }]);
        if (untyped[0] && untyped[0].n) log(`locations：${untyped[0].n} 条没有引用指向，type 留空（历史孤儿）`);
        // 唯一键：3 列 → 4 列（旧索引名是 Prisma 按字段拼的，drop 掉再建，名字与 schema 对齐）
        await prisma.$executeRawUnsafe(`DROP INDEX IF EXISTS "locations_name_instanceId_scope_key"`);
        await prisma
          .$executeRawUnsafe(
            `CREATE UNIQUE INDEX IF NOT EXISTS "locations_name_instanceId_scope_type_key"
               ON locations (name, "instanceId", scope, type)`,
          )
          .catch((e) => log(`locations：唯一索引重建失败（${String(e && e.message).split('\n')[0]}）`));
        await prisma.$executeRawUnsafe(
          `CREATE INDEX IF NOT EXISTS locations_instanceId_scope_idx ON locations ("instanceId", scope)`,
        );
        log('locations：type 列与四列唯一键就绪');
      }
    }

    /** 在字典里查 / 建一条位置，返回 id（原生 SQL，不依赖 Prisma Client 的模型） */
    const ensureLocation = async (name, instanceId, scope, type) => {
      const n = String(name || '').trim().slice(0, 80);
      if (!n) return '';
      const kind = String(type || '');
      const found = await q(
        'SELECT id FROM locations WHERE name = $1 AND "instanceId" = $2 AND scope = $3 AND type = $4 LIMIT 1',
        n,
        String(instanceId || ''),
        String(scope || ''),
        kind,
      );
      if (found.length) return found[0].id;
      const id = newId();
      await prisma.$executeRawUnsafe(
        `INSERT INTO locations (id, name, "instanceId", scope, owner, type, metas, "createdAt")
         VALUES ($1, $2, $3, $4, $5, $6, '{}', CURRENT_TIMESTAMP)
         ON CONFLICT (name, "instanceId", scope, type) DO NOTHING`,
        id,
        n,
        String(instanceId || ''),
        String(scope || ''),
        String(scope || ''),
        kind,
      );
      const again = await q(
        'SELECT id FROM locations WHERE name = $1 AND "instanceId" = $2 AND scope = $3 AND type = $4 LIMIT 1',
        n,
        String(instanceId || ''),
        String(scope || ''),
        kind,
      );
      return again.length ? again[0].id : id;
    };

    // 5.1 瞬间：note_moments.location → notes.locationId
    if ((await tableExists('note_moments')) && (await tableExists('notes')) && (await tableExists('locations'))) {
      const hasNotesLoc = await columnExists('notes', 'locationId');
      if (!hasNotesLoc) {
        log('notes：缺少 locationId 列，先建列');
        if (!CHECK_ONLY) {
          await prisma.$executeRawUnsafe(`ALTER TABLE notes ADD COLUMN IF NOT EXISTS "locationId" text NOT NULL DEFAULT ''`);
        }
      }
      const hasOldLoc = await columnExists('note_moments', 'location');
      if (!hasOldLoc) {
        log('note_moments：location 列已不存在（已升级过），跳过位置迁移');
      } else if (!CHECK_ONLY) {
        const rows = await q(
          `SELECT m."noteId", m.location, n."instanceId", n.author
             FROM note_moments m JOIN notes n ON n.id = m."noteId"
            WHERE coalesce(m.location, '') <> '' AND coalesce(n."locationId", '') = ''`,
        );
        let moved = 0;
        for (const r of rows) {
          const id = await ensureLocation(r.location, r.instanceId, r.author, 'moment');
          if (!id) continue;
          await prisma.$executeRawUnsafe('UPDATE notes SET "locationId" = $1 WHERE id = $2', id, r.noteId);
          moved += 1;
        }
        log(`note_moments：位置迁移完成 ${moved} 条${rows.length ? `（候选 ${rows.length}）` : ''}`);
      }
    }

    // 5.2 登记：reg_entries.placeName → reg_entries.locationId
    if ((await tableExists('reg_entries')) && (await tableExists('locations'))) {
      const hasEntryLoc = await columnExists('reg_entries', 'locationId');
      if (!hasEntryLoc) {
        log('reg_entries：缺少 locationId 列，先建列');
        if (!CHECK_ONLY) {
          await prisma.$executeRawUnsafe(`ALTER TABLE reg_entries ADD COLUMN IF NOT EXISTS "locationId" text NOT NULL DEFAULT ''`);
        }
      }
      const hasPlace = await columnExists('reg_entries', 'placeName');
      if (!hasPlace) {
        log('reg_entries：placeName 列已不存在（已升级过），跳过位置迁移');
      } else if (!CHECK_ONLY) {
        const rows = await q(
          `SELECT id, "placeName", "instanceId", owner FROM reg_entries
            WHERE coalesce("placeName", '') <> '' AND coalesce("locationId", '') = ''`,
        );
        let moved = 0;
        for (const r of rows) {
          const id = await ensureLocation(r.placeName, r.instanceId, r.owner, 'register');
          if (!id) continue;
          await prisma.$executeRawUnsafe('UPDATE reg_entries SET "locationId" = $1 WHERE id = $2', id, r.id);
          moved += 1;
        }
        log(`reg_entries：位置迁移完成 ${moved} 条${rows.length ? `（候选 ${rows.length}）` : ''}`);
      }
    }

    // 5.3 文章 / 待办：新增 locationId（无需回填）
    if (await tableExists('articles')) {
      if (!(await columnExists('articles', 'locationId'))) {
        log('articles：缺少 locationId 列，先建列');
        if (!CHECK_ONLY) {
          await prisma.$executeRawUnsafe(`ALTER TABLE articles ADD COLUMN IF NOT EXISTS "locationId" text NOT NULL DEFAULT ''`);
        }
      }
    }

    // ------------------------------------------------------------
    // 规则 3：users.username 重复（主键/唯一约束级别的老问题）
    //   username 一直是唯一键，正常不会重复；这里只做报告，不动数据。
    // ------------------------------------------------------------
    if (await tableExists('users')) {
      const dupUsers = await q(
        `SELECT username, count(*)::int AS c FROM users GROUP BY username HAVING count(*) > 1`,
      );
      if (dupUsers.length) {
        log(`users：⚠️ 存在 ${dupUsers.length} 组重复用户名，需人工处理（脚本不敢自动合并账户）`);
        for (const u of dupUsers.slice(0, 10)) log(`  · ${u.username} × ${u.c}`);
      }
    }

    // ------------------------------------------------------------
    // 规则 4（v1.4.1.11）：清空 reg_entries.conditions 的历史快照
    //   条件判断自 v1.4.1.10 起只存 reg_trackers；v1.4.1.11 起读取端也不再回落本列。
    //   升级时先把「条目没规则、登记却有快照」的历史数据归并回条目（避免丢判定），
    //   再把本列全部清空 —— 判定结果从此只由条目上的规则决定。
    //   幂等：没有非空快照时一句数据都不改。
    // ------------------------------------------------------------
    if ((await tableExists('reg_entries')) && (await columnExists('reg_entries', 'conditions'))) {
      const left = await q(
        `SELECT count(*)::int AS c FROM reg_entries WHERE conditions IS NOT NULL AND conditions <> '[]'`,
      );
      const n = left[0].c;
      if (n === 0) {
        log('reg_entries.conditions：无历史快照');
      } else if (CHECK_ONLY) {
        log(`reg_entries.conditions：有 ${n} 条历史快照待清理（--check 模式，不改数据）`);
      } else {
        // ① 归并：条目本身没有规则时才写回（每个条目取最近更新的一条快照）
        const merged = await prisma.$executeRawUnsafe(
          `UPDATE reg_trackers t SET conditions = e.conditions
             FROM (
               SELECT DISTINCT ON ("trackerId") "trackerId", conditions
                 FROM reg_entries
                WHERE conditions IS NOT NULL AND conditions <> '[]'
                ORDER BY "trackerId", "updatedAt" DESC
             ) e
            WHERE t.id = e."trackerId"
              AND (t.conditions IS NULL OR t.conditions = '[]' OR t.conditions = '')`,
        );
        // ② 清空登记表上的快照
        const cleared = await prisma.$executeRawUnsafe(
          `UPDATE reg_entries SET conditions = '[]' WHERE conditions IS NOT NULL AND conditions <> '[]'`,
        );
        log(`reg_entries.conditions：归并 ${merged} 个条目、清空 ${cleared} 条快照`);
      }
    }

    // ------------------------------------------------------------
    // 规则 5（v1.4.1.12）：reg_trackers.durationUnit（时长单位）
    //   v1.4.1.12 起「时长」的换算单位从 unit（时 / 天）拆成独立字段
    //   durationUnit（时 / 分 / 秒 / 天 / 月 / 年）。
    //   db push 会给新列补默认值「时」—— 老库里 unit = 天 的时长条目
    //   如果被直接改成「时」，历史数值会瞬间放大 24 倍。
    //   所以先自己建列（默认空串），按老 unit 回填（时/小时/h → 时，其余 → 天），
    //   非时长条目统一补「时」；之后再让 db push 只改列默认值，不会动已填数据。
    //   幂等：只补空值，用户后来手动选过的单位不会被覆盖。
    // ------------------------------------------------------------
    if ((await tableExists('reg_trackers')) && (await columnExists('reg_trackers', 'valueType'))) {
      if (!(await columnExists('reg_trackers', 'durationUnit'))) {
        log('reg_trackers：缺少 durationUnit 列，先建列');
        if (!CHECK_ONLY) {
          await prisma.$executeRawUnsafe(
            `ALTER TABLE reg_trackers ADD COLUMN IF NOT EXISTS "durationUnit" text NOT NULL DEFAULT ''`,
          );
        }
      }
      const hasDur = await columnExists('reg_trackers', 'durationUnit');
      if (hasDur && !CHECK_ONLY) {
        const raw = String(
          (await q(
            `SELECT count(*)::int AS c FROM reg_trackers
              WHERE "durationUnit" IS NULL OR "durationUnit" = ''`,
          ))[0].c || 0,
        );
        const filled = await prisma.$executeRawUnsafe(
          `UPDATE reg_trackers
              SET "durationUnit" = CASE
                WHEN "valueType" <> 'duration' THEN '时'
                WHEN lower(coalesce(unit, '')) IN ('时', '小时', 'h', 'hour', 'hours') THEN '时'
                ELSE '天'
              END
            WHERE "durationUnit" IS NULL OR "durationUnit" = ''`,
        );
        log(`reg_trackers.durationUnit：待回填 ${raw} 条，已回填 ${filled} 条`);
      } else if (!hasDur) {
        log('reg_trackers.durationUnit：列尚未创建（--check 模式，跳过回填）');
      }
    } else {
      log('reg_trackers：表不存在（首次安装，跳过时长单位）');
    }

    // ------------------------------------------------------------
    // 规则 6（v1.4.1.15）：「单价」类型彻底下线 → 历史条目归一到「存量」
    //   v1.4.1.14 只是前端下拉不再给出 price，后端枚举留着兜旧请求；
    //   v1.4.1.15 把枚举与标签映射一并删掉，写入 price 会被校验拒绝。
    //   但老库里如果是 v1.4.1.14 之前建的「单价」条目，valueType 仍是 price，
    //   不归一的话列表 / 导出会显示成原始的 "price" 字样，编辑保存也会被拒。
    //   口径：price 与 stock 同为「余额 / 结余」语义（存量就是要替代它），
    //   所以直接改写为 stock —— 只改类型，单位、分母、数值一个都不动。
    //   幂等：改完就没有 price 行了，重复执行是空操作。
    // ------------------------------------------------------------
    if ((await tableExists('reg_trackers')) && (await columnExists('reg_trackers', 'valueType'))) {
      const priceRows = await q(
        `SELECT count(*)::int AS c FROM reg_trackers WHERE "valueType" = 'price'`,
      );
      const n = String((priceRows[0] && priceRows[0].c) || 0);
      if (n === '0') {
        log('reg_trackers.valueType：无 price 条目（无需归一）');
      } else if (CHECK_ONLY) {
        log(`reg_trackers.valueType：发现 ${n} 条 price 条目（--check 模式，不改数据）`);
      } else {
        const changed = await prisma.$executeRawUnsafe(
          `UPDATE reg_trackers SET "valueType" = 'stock' WHERE "valueType" = 'price'`,
        );
        log(`reg_trackers.valueType：发现 ${n} 条 price 条目，已改写为 stock ${changed} 条`);
      }
    }

    log(CHECK_ONLY ? '检查完成（未修改任何数据）' : '兼容处理完成');
  } catch (e) {
    log(`兼容处理异常（已忽略，继续执行 db push）：${e && e.message ? String(e.message).split('\n')[0] : e}`);
  } finally {
    await prisma.$disconnect().catch(() => {});
  }
}

main().then(
  () => process.exit(0),
  () => process.exit(0),
);
