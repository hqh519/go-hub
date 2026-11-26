import { prisma } from './prisma';

/**
 * 位置字典（v1.4.1.4，v1.4.1.5 加来源类型）—— 全站共用的一张「地名字典」。
 *
 * 背景：瞬间的 `note_moments.location`、登记的 `reg_entries.placeName` 各存一份自由文本，
 * 同一个地方在不同表里写法不一，候选也没法互相复用。v1.4.1.4 统一抽到 `locations` 表，
 * 各处只留 `locationId`（notes / reg_entries / articles）。
 *
 * v1.4.1.5（需求）：字典要记录「这条位置是从哪个模块来的」，于是加 `type`：
 *   · 键变成 名称 + 实例 + 账户 + 类型（`@@unique([name, instanceId, scope, type])`）——
 *     同一个地名在瞬间里填过、在登记里也填过，就是两条记录，各自带自己的类型；
 *   · 候选列表**默认仍跨类型去重**（一个地方就是一个地方，瞬间填过的登记也能选到），
 *     需要只看某一类时传 `type` 即可；
 *   · 读取侧（`locationNameMap` / `attachLocationNames`）只按 id 换名称，与类型无关。
 *
 * 对外 API 仍以**名称**为契约（前后端传 `location` / `placeName` 字符串），
 * 由这里负责「查 / 建 → 换成 id」，读的时候再批量换回名称 —— 调用方不用关心 id。
 */

/** 位置来源类型：与 `markers.type` 一样的取词口径，前端不做映射 */
export const LOCATION_TYPE = {
  /** 瞬间 */
  moment: 'moment',
  /** 记事（备忘录） */
  note: 'note',
  /** 待办 */
  todo: 'todo',
  /** 文章 */
  article: 'article',
  /** 登记 */
  register: 'register',
} as const;

export type LocationType = (typeof LOCATION_TYPE)[keyof typeof LOCATION_TYPE] | '';

export function locationScope(instanceId: string, owner: string) {
  return {
    instanceId: String(instanceId || ''),
    scope: String(owner || ''),
  };
}

/** 先查后建；撞唯一键时回查一次（并发安全，与 findOrCreateMarker 同一套做法） */
export async function findOrCreateLocation(
  name: string,
  instanceId: string,
  owner: string,
  type: LocationType = '',
): Promise<{ id: string; name: string } | null> {
  const n = String(name || '').trim().slice(0, 80);
  if (!n) return null;
  const scope = locationScope(instanceId, owner);
  const kind = String(type || '');
  const existed = await prisma.location.findFirst({ where: { ...scope, name: n, type: kind } });
  if (existed) return { id: existed.id, name: existed.name };
  try {
    const created = await prisma.location.upsert({
      where: { name_instanceId_scope_type: { name: n, ...scope, type: kind } },
      update: {},
      create: { name: n, ...scope, type: kind, owner: String(owner || '') },
    });
    return { id: created.id, name: created.name };
  } catch {
    const again = await prisma.location.findFirst({ where: { ...scope, name: n, type: kind } });
    return again ? { id: again.id, name: again.name } : null;
  }
}

/**
 * 名称 → 一批 id（同名可能有多条，因为按来源类型分家了）。
 *
 * 用于「按位置筛选」这类只读场景：只给名称时跨类型全取，避免筛选漏掉别的模块建的那条；
 * 传了 `type` 就只取该类型下的那一条。
 */
export async function findLocationIds(
  name: string,
  instanceId: string,
  owner: string,
  type: LocationType = '',
): Promise<string[]> {
  const n = String(name || '').trim();
  if (!n) return [];
  const rows = await prisma.location.findMany({
    where: {
      ...locationScope(instanceId, owner),
      name: n,
      ...(type ? { type: String(type) } : {}),
    },
    select: { id: true },
  });
  return rows.map((r) => r.id);
}

/** 名称 → 单个 id；找不到就返回空串（只读场景，不建数据）。优先级：指定类型 → 任意类型 */
export async function findLocationId(
  name: string,
  instanceId: string,
  owner: string,
  type: LocationType = '',
): Promise<string> {
  const ids = await findLocationIds(name, instanceId, owner, type);
  return ids.length ? ids[0] : '';
}

/** 批量把 id 换回名称（一次查询，调用方按 map 取值） */
export async function locationNameMap(ids: string[]): Promise<Map<string, string>> {
  const list = Array.from(new Set(ids.map((x) => String(x || '')).filter(Boolean)));
  if (!list.length) return new Map();
  const rows = await prisma.location.findMany({
    where: { id: { in: list } },
    select: { id: true, name: true },
  });
  return new Map(rows.map((r) => [r.id, String(r.name || '')]));
}

/**
 * 给一批记录补上 `placeName`（= locations.name）字段。
 *
 * 这样做的好处：所有「按地点筛选 / 导出 / 候选统计」的既有代码读的都是 `r.placeName`，
 * 换成字典后只要在入口补一次名称，下游一行都不用改。
 */
export async function attachLocationNames<T extends Record<string, any>>(rows: T[]): Promise<T[]> {
  if (!rows.length) return rows;
  const map = await locationNameMap(rows.map((r) => String(r?.locationId || '')));
  if (!map.size) return rows;
  for (const r of rows) (r as any).placeName = map.get(String(r?.locationId || '')) || '';
  return rows;
}

/**
 * 候选列表：当前账户 + 当前实例下用过的位置（最近创建的在前）。
 *
 * **两段式口径（v1.4.1.6，需求）**：
 *   · `keyword` 为空（光标刚进输入框）→ 只给 `type` 这一类的历史，
 *     瞬间里看到的就是以前在瞬间填过的位置，不掺别的模块；
 *   · `keyword` 非空（开始输入）→ **忽略 type**，在整个实例里跨类型搜，
 *     这样在瞬间里输入「南雄」也能搜到登记/记事里填过的同一地点。
 * 不传 `type` 时两段都是跨类型（老接口 / 兼容口径）。
 */
export async function pickLocationNames(
  instanceId: string,
  owner: string,
  keyword = '',
  type: string = '',
): Promise<string[]> {
  const me = String(owner || '');
  if (!me) return [];
  const kw = String(keyword || '').trim();
  const rows = await prisma.location.findMany({
    where: {
      ...locationScope(instanceId, me),
      ...(kw
        ? { name: { contains: kw, mode: 'insensitive' as const } }
        : type
          ? { type: String(type) }
          : {}),
    },
    orderBy: { createdAt: 'desc' },
    take: 60,
    select: { name: true },
  });
  const seen = new Set<string>();
  const out: string[] = [];
  for (const r of rows) {
    const v = String(r.name || '').trim();
    if (!v || seen.has(v.toLowerCase())) continue;
    seen.add(v.toLowerCase());
    out.push(v);
    if (out.length >= 20) break;
  }
  return out;
}

/** 按关键字找一批 locationId（用于「关键词搜索」这种查询层过滤）——跨类型命中 */
export async function locationIdsByKeyword(keyword: string, instanceId: string, owner: string): Promise<string[]> {
  const kw = String(keyword || '').trim();
  if (!kw) return [];
  const rows = await prisma.location.findMany({
    where: { ...locationScope(instanceId, owner), name: { contains: kw, mode: 'insensitive' } },
    select: { id: true },
    take: 200,
  });
  return rows.map((r) => r.id);
}
