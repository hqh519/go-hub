/**
 * 文章板块 · 服务层（v1.4.0）
 * ----------------------------------------------------------------------------
 * 文章（article）/ 待办（todo）/ 导航（nav）共用 `articles` 一张表，靠 type 区分。
 * 本文件负责：
 *   1) 分类目录（article_folders）—— 建 / 改名 / 移动 / 删除上浮 / 同级排序；
 *   2) 文章 CRUD —— 列表（不拉全文）/ 详情（含页签与标签）/ 元信息保存（乐观锁）；
 *   3) 页签批量保存 —— 正文真源在页签里，保存后同步镜像正文、字数与待办完成率；
 *   4) 标签（复用 tags 表，type 跟随文章类型）；
 *   5) 回收站 —— 软删 / 恢复 / 彻底删除。
 *
 * 三条硬约束：
 *   · 权限一律 `author = viewer` + `instanceId` 双收窄，与记事 / 瞬间同一口径；
 *   · 列表必须走 select 投影：正文可能几万字，拉全文等于把列表页变成下载页；
 *   · 版本号只在「元信息保存」和「页签保存」时 +1，冲突返回 409 交给前端选择覆盖或放弃。
 */
import { Injectable } from '@nestjs/common';
import { prisma } from '../common/prisma';
import { appLog } from '../common/app-log';
import { findOrCreateTag, tagScope } from '../common/tags';
import { findOrCreateMarker } from '../common/markers';
/* v1.4.1.4：位置字典（待办编辑区标题栏「位置」）；v1.4.1.5 起按来源类型分家 */
import { attachLocationNames, findOrCreateLocation, LOCATION_TYPE } from '../common/locations';
import { safeParse, normalizeTagNames, MAX_TAGS_PER_NOTE } from '../notes/notes.util';
import {
  MAX_ARTICLE_EXCERPT,
  MAX_ARTICLE_NOTE,
  MAX_ARTICLE_TABS,
  MAX_ARTICLE_TITLE,
  MAX_TAB_CONTENT,
  MAX_TAB_TITLE,
  countArticleWords,
  countTodoTasks,
  excerptOfArticle,
  todoNamesOfArticle,
  todoNameItemsOfArticle,
  normalizeArticleStatus,
  normalizeArticleType,
} from './article.util';

function asInt(v: unknown, d = 0): number {
  const n = Number(v);
  return Number.isFinite(n) ? Math.trunc(n) : d;
}

/** v1.4.2-2：每篇内容最多保留多少条历史快照（与 note_histories 同一口径，超出删最旧） */
const MAX_HISTORY = 100;

function timeOf(v: unknown): number {
  if (!v) return 0;
  const t = v instanceof Date ? v.getTime() : new Date(String(v)).getTime();
  return Number.isFinite(t) ? t : 0;
}

export type ArticleListItem = {
  id: string;
  type: string;
  title: string;
  excerpt: string;
  folderId: string;
  folderName: string;
  status: string;
  done: boolean;
  views: number;
  comments: number;
  wordCount: number;
  todoTotal: number;
  todoDone: number;
  version: number;
  tags: string[];
  coverFileId: string;
  coverName: string;
  /** v1.4.1.1：待办截止时间（0 = 未设），列表据此算「剩几天 / 剩几时」 */
  dueAt: number;
  /** v1.4.2-2：待办完成时间（0 = 未完成 / 旧数据未记） */
  completedAt: number;
  /** v1.4.1.9：简介里出现的任务名与完成状态（仅待办、且简介来自任务名时非空） */
  excerptTasks: Array<{ name: string; done: boolean }>;
  createdAt: number;
  updatedAt: number;
  publishedAt: number;
};

@Injectable()
export class ArticleService {
  /** 列表投影：刻意不含 content（几万字正文不进列表） */
  private readonly LIST_SELECT = {
    id: true,
    type: true,
    title: true,
    excerpt: true,
    content: true, // 仅用于「没有摘要时」现算兜底，见下
    folderId: true,
    status: true,
    done: true,
    views: true,
    comments: true,
    wordCount: true,
    todoTotal: true,
    todoDone: true,
    version: true,
    coverFileId: true,
    author: true,
    /// v1.4.1.1：待办截止时间 —— 列表直接算「剩几天」，不必再查一次详情
    dueAt: true,
    /// v1.4.2-2：待办完成时间（列表勾选时写入）
    completedAt: true,
    createdAt: true,
    updatedAt: true,
    publishedAt: true,
  } as const;

  // ==========================================================
  //  分类目录
  // ==========================================================

  /**
   * 目录树（扁平数组，前端按 parentId 组树）。
   * 每个节点带 totalCount = 自身 + 所有子孙目录下的文章数（不含回收站）。
   */
  async listFolders(viewer: string, instanceId: string, typeRaw: unknown) {
    const type = normalizeArticleType(typeRaw);
    const where = { author: viewer, instanceId, type };
    const [folders, rows] = await Promise.all([
      prisma.articleFolder.findMany({ where, orderBy: [{ sort: 'asc' }, { createdAt: 'asc' }] }),
      prisma.article.groupBy({
        by: ['folderId'],
        where: { author: viewer, instanceId, type, status: { not: 'deleted' } },
        _count: { _all: true },
      }),
    ]);
    const direct = new Map<string, number>();
    for (const r of rows as Array<{ folderId: string; _count: { _all: number } }>) {
      direct.set(String(r.folderId || ''), Number(r._count?._all || 0));
    }
    const nodes = folders.map((f) => ({
      id: String(f.id),
      name: String(f.name || ''),
      parentId: String(f.parentId || ''),
      sort: asInt(f.sort),
      type: String(f.type || type),
      directCount: direct.get(String(f.id)) || 0,
      totalCount: 0,
      createdAt: timeOf(f.createdAt),
    }));
    // 自底向上累加子孙计数（树深有限，按父链回填即可，不需要递归）
    const byId = new Map(nodes.map((n) => [n.id, n]));
    for (const n of nodes) n.totalCount = n.directCount;
    for (const n of nodes) {
      let cur = n.parentId ? byId.get(n.parentId) : undefined;
      let guard = 0;
      while (cur && guard < 64) {
        cur.totalCount += n.directCount;
        cur = cur.parentId ? byId.get(cur.parentId) : undefined;
        guard += 1;
      }
    }
    return {
      type,
      nodes,
      unfiled: direct.get('') || 0,
      total: nodes.reduce((s, n) => s + n.directCount, 0) + (direct.get('') || 0),
    };
  }

  async createFolder(viewer: string, instanceId: string, input: { type?: unknown; name?: unknown; parentId?: unknown }) {
    const type = normalizeArticleType(input.type);
    const name = String(input.name ?? '').trim().slice(0, 60) || '新建分类';
    const parentId = String(input.parentId ?? '');
    if (parentId) {
      const parent = await prisma.articleFolder.findFirst({ where: { id: parentId, author: viewer, instanceId, type } });
      if (!parent) return { error: '上级分类不存在' as string };
    }
    const max = await prisma.articleFolder.aggregate({
      where: { author: viewer, instanceId, type, parentId },
      _max: { sort: true },
    });
    const folder = await prisma.articleFolder.create({
      data: { type, name, parentId, author: viewer, instanceId, sort: asInt(max._max.sort) + 10 },
    });
    appLog.info('article', `新建分类「${name}」（${viewer}@${instanceId || 'default'} · ${type}）`);
    return { folder: this.folderOut(folder) };
  }

  private folderOut(f: {
    id: string;
    type: string;
    name: string;
    parentId: string;
    sort: number;
    createdAt: Date;
  }) {
    return {
      id: String(f.id),
      type: String(f.type || ''),
      name: String(f.name || ''),
      parentId: String(f.parentId || ''),
      sort: asInt(f.sort),
      createdAt: timeOf(f.createdAt),
    };
  }

  async updateFolder(
    viewer: string,
    instanceId: string,
    id: string,
    input: { name?: unknown; parentId?: unknown; sort?: unknown; type?: unknown },
  ) {
    const type = normalizeArticleType(input.type);
    const row = await prisma.articleFolder.findFirst({ where: { id, author: viewer, instanceId, type } });
    if (!row) return { error: '分类不存在' as string };
    const data: Record<string, unknown> = {};
    if (input.name !== undefined) {
      const name = String(input.name ?? '').trim().slice(0, 60);
      if (!name) return { error: '分类名称不能为空' as string };
      data.name = name;
    }
    if (input.parentId !== undefined) {
      const pid = String(input.parentId ?? '');
      if (pid === id) return { error: '不能把分类挂到自己下面' as string };
      if (pid) {
        // 防环：目标上级不能是自己的子孙
        const all = await prisma.articleFolder.findMany({ where: { author: viewer, instanceId, type } });
        const byId = new Map(all.map((f) => [String(f.id), String(f.parentId || '')]));
        let cur = pid;
        let guard = 0;
        while (cur && guard < 128) {
          if (cur === id) return { error: '不能把分类挂到自己的子孙下面' as string };
          cur = byId.get(cur) || '';
          guard += 1;
        }
        const target = await prisma.articleFolder.findFirst({ where: { id: pid, author: viewer, instanceId, type } });
        if (!target) return { error: '目标分类不存在' as string };
      }
      data.parentId = pid;
    }
    if (input.sort !== undefined) data.sort = asInt(input.sort);
    const folder = await prisma.articleFolder.update({ where: { id }, data: data as never });
    appLog.info('article', `更新分类 ${id}：${JSON.stringify(data)}`);
    return { folder: this.folderOut(folder) };
  }

  /**
   * 删除分类：子分类上浮到被删分类的上级，分类下的文章改为「未分类」。
   * 不删文章 —— 与记事树「删除节点」的语义一致：删的是分组，不是内容。
   */
  async deleteFolder(viewer: string, instanceId: string, id: string, typeRaw: unknown) {
    const type = normalizeArticleType(typeRaw);
    const row = await prisma.articleFolder.findFirst({ where: { id, author: viewer, instanceId, type } });
    if (!row) return { error: '分类不存在' as string };
    const [movedFolders, movedArticles] = await Promise.all([
      prisma.articleFolder.updateMany({ where: { parentId: id, author: viewer, instanceId, type }, data: { parentId: row.parentId } }),
      prisma.article.updateMany({ where: { folderId: id, author: viewer, instanceId, type }, data: { folderId: '' } }),
    ]);
    await prisma.articleFolder.delete({ where: { id } });
    appLog.info(
      'article',
      `删除分类「${row.name}」：上浮子分类 ${movedFolders.count} 个 / 文章 ${movedArticles.count} 篇改为未分类`,
    );
    return { ok: true, movedFolders: movedFolders.count, movedArticles: movedArticles.count };
  }

  async reorderFolders(viewer: string, instanceId: string, typeRaw: unknown, parentId: string, ids: unknown) {
    const type = normalizeArticleType(typeRaw);
    const list = Array.isArray(ids) ? ids.map((x) => String(x)) : [];
    let sort = 10;
    for (const id of list) {
      await prisma.articleFolder.updateMany({
        where: { id, author: viewer, instanceId, type, parentId: String(parentId || '') },
        data: { sort },
      });
      sort += 10;
    }
    return { ok: true };
  }

  /**
   * v1.4.2（需求）：分类「更改实例」——把该分类连同全部子分类、
   * 以及它们下面的文章 / 待办，整体搬到同账号的另一个实例。
   *
   * 几个必须处理的点：
   *   · 只搬「源头这一份」，子孙靠 collectFolderIds 一次性收齐；
   *   · 搬过去后原分类的 parentId 变成旧实例里的节点 → 置空，落到新实例根级；
   *   · 文章跟着分类走（folderId 命中即搬），未分类的文章不受影响；
   *   · 目标实例里已存在同名分类不算冲突（分类名可以重复），直接放行。
   */
  async changeFolderInstance(viewer: string, instanceId: string, id: string, toInstanceIdRaw: unknown) {
    const from = String(instanceId || '');
    const to = String(toInstanceIdRaw ?? '');
    if (to === from) return { error: '已经是当前实例' as string };
    const row = await prisma.articleFolder.findFirst({
      where: { id, author: viewer, instanceId: from },
      select: { id: true, name: true, type: true, parentId: true },
    });
    if (!row) return { error: '分类不存在' as string };
    const type = normalizeArticleType(row.type);
    const ids = await this.collectFolderIds(viewer, from, type, id);
    const [folders, articles] = await prisma.$transaction([
      prisma.articleFolder.updateMany({ where: { id: { in: ids }, author: viewer, instanceId: from }, data: { instanceId: to } }),
      prisma.article.updateMany({
        where: { author: viewer, instanceId: from, type, folderId: { in: ids } },
        data: { instanceId: to },
      }),
    ]);
    // 根节点置空父级：新实例里没有旧实例的那个上级
    await prisma.articleFolder.update({ where: { id }, data: { parentId: '' } });
    appLog.info('article', `分类「${row.name}」更改实例：${from || '默认'} → ${to || '默认'}（分类 ${folders.count} / 内容 ${articles.count}）`);
    return { ok: true, folders: folders.count, articles: articles.count, instanceId: to };
  }

  // ==========================================================
  //  文章列表 / 详情
  // ==========================================================

  /** 收集某分类及其全部子孙分类 id（列表「含子分类」用） */
  private async collectFolderIds(viewer: string, instanceId: string, type: string, rootId: string) {
    const all = await prisma.articleFolder.findMany({ where: { author: viewer, instanceId, type }, select: { id: true, parentId: true } });
    const children = new Map<string, string[]>();
    for (const f of all) {
      const p = String(f.parentId || '');
      const arr = children.get(p);
      if (arr) arr.push(String(f.id));
      else children.set(p, [String(f.id)]);
    }
    const out: string[] = [];
    const queue = [rootId];
    let guard = 0;
    while (queue.length && guard < 5000) {
      const cur = queue.shift() as string;
      out.push(cur);
      for (const c of children.get(cur) || []) queue.push(c);
      guard += 1;
    }
    return out;
  }

  async listArticles(input: {
    viewer: string;
    instanceId: string;
    type?: unknown;
    folderId?: string;
    /** true = 连子分类一起列 */
    deep?: boolean;
    status?: string;
    search?: string;
    page?: number;
    pageSize?: number;
    /** 'updated' | 'created' | 'title' */
    sort?: string;
  }) {
    const { viewer, instanceId } = input;
    const type = normalizeArticleType(input.type);
    const page = Math.max(1, asInt(input.page, 1));
    const pageSize = Math.min(200, Math.max(1, asInt(input.pageSize, 30)));
    const where: Record<string, unknown> = { author: viewer, instanceId, type };

    const status = String(input.status ?? '');
    where.status = status === 'deleted' ? 'deleted' : { not: 'deleted' };
    if (status === 'draft') where.status = 'draft';
    if (status === 'published') where.status = 'published';

    const folderId = String(input.folderId ?? '');
    if (folderId === '__unfiled') where.folderId = '';
    else if (folderId && folderId !== '__all') {
      where.folderId = input.deep ? { in: await this.collectFolderIds(viewer, instanceId, type, folderId) } : folderId;
    }

    const search = String(input.search ?? '').trim();
    if (search) {
      where.OR = [
        { title: { contains: search, mode: 'insensitive' } },
        { excerpt: { contains: search, mode: 'insensitive' } },
        { content: { contains: search, mode: 'insensitive' } },
      ];
    }

    const sortKey = String(input.sort || (type === 'todo' ? 'default' : 'updated'));
    /* 'default' 只对待办有意义（见下面的两段合并），文章按「最近更新」兜底 */
    const orderBy =
      sortKey === 'created'
        ? [{ createdAt: 'desc' as const }]
        : sortKey === 'title'
          ? [{ title: 'asc' as const }]
          : sortKey === 'default'
            ? [{ createdAt: 'desc' as const }]
            : [{ updatedAt: 'desc' as const }];

    const [total, doneRows] = await Promise.all([
      prisma.article.count({ where: where as never }),
      /*
       * v1.4.2（需求）：待办列表结尾显示「已完成 x 项 / 未完成 x 项」。
       * 统计的是**整份筛选结果**，不是当前这一页，所以不能在前端数 list；
       * 只对待办类型多跑一条聚合，文章列表不受影响。
       */
      type === 'todo'
        ? prisma.article.groupBy({
            by: ['done'],
            where: where as never,
            _count: { _all: true },
          })
        : Promise.resolve([] as Array<{ done: boolean; _count: { _all: number } }>),
    ]);
    let doneCount = 0;
    let undoneCount = 0;
    for (const g of doneRows as Array<{ done: boolean; _count?: { _all?: number } }>) {
      const n = Number(g?._count?._all || 0);
      if (g.done) doneCount += n;
      else undoneCount += n;
    }

    let rows: Array<Record<string, unknown>>;
    if (type === 'todo' && sortKey === 'default' && status !== 'deleted') {
      rows = await this.listTodoDefault(where, page, pageSize, undoneCount, doneCount);
    } else {
      rows = (await prisma.article.findMany({
        where: where as never,
        orderBy,
        skip: (page - 1) * pageSize,
        take: pageSize,
        select: this.LIST_SELECT as never,
      })) as Array<Record<string, unknown>>;
    }

    const ids = (rows as Array<{ id: string }>).map((r) => String(r.id));
    const [tagLinks, folders, covers] = await Promise.all([
      ids.length
        ? prisma.articleTag.findMany({
            where: { articleId: { in: ids } },
            include: { tag: { select: { id: true, name: true } } },
          })
        : Promise.resolve([]),
      prisma.articleFolder.findMany({ where: { author: viewer, instanceId, type }, select: { id: true, name: true } }),
      (() => {
        const coverIds = (rows as Array<{ coverFileId: string }>).map((r) => String(r.coverFileId || '')).filter(Boolean);
        return coverIds.length
          ? prisma.fileRecord.findMany({ where: { id: { in: coverIds } }, select: { id: true, name: true } })
          : Promise.resolve([]);
      })(),
    ]);
    const tagMap = new Map<string, string[]>();
    for (const link of tagLinks as Array<{ articleId: string; tag: { name: string } }>) {
      const key = String(link.articleId);
      const arr = tagMap.get(key);
      if (arr) arr.push(String(link.tag?.name || ''));
      else tagMap.set(key, [String(link.tag?.name || '')]);
    }
    const folderMap = new Map((folders as Array<{ id: string; name: string }>).map((f) => [String(f.id), String(f.name || '')]));
    const coverMap = new Map((covers as Array<{ id: string; name: string }>).map((f) => [String(f.id), String(f.name || '')]));

    const list: ArticleListItem[] = (rows as Array<Record<string, unknown>>).map((r) => {
      const id = String(r.id);
      /*
       * v1.4.1.1（需求）：
       *   · 待办 → 摘要为空时先取正文里的任务项名称，没有任务项才回落正文；
       *   · 文章 → 摘要为空时回落正文（过滤代码 / 附件等非文本）。
       */
      const excerpt =
        String(r.excerpt || '').trim() ||
        (String(r.type || type) === 'todo' ? todoNamesOfArticle(r.content, 140) : '') ||
        excerptOfArticle(r.content, 140);
      /*
       * v1.4.1.9：简介来自正文任务名时，把「名称 + 是否勾选」一并带上，
       * 前端据此给已完成的待办名加删除线。手填过摘要就没有对应关系，给空数组。
       */
      const excerptTasks = !String(r.excerpt || '').trim() && String(r.type || type) === 'todo'
        ? todoNameItemsOfArticle(r.content)
        : [];
      const folderIdOf = String(r.folderId || '');
      return {
        id,
        type: String(r.type || type),
        title: String(r.title || ''),
        excerpt,
        excerptTasks,
        folderId: folderIdOf,
        folderName: folderIdOf ? folderMap.get(folderIdOf) || '' : '',
        status: String(r.status || 'draft'),
        author: String(r.author || ''),
        done: !!r.done,
        views: asInt(r.views),
        comments: asInt(r.comments),
        wordCount: asInt(r.wordCount),
        todoTotal: asInt(r.todoTotal),
        todoDone: asInt(r.todoDone),
        version: asInt(r.version, 1),
        tags: tagMap.get(id) || [],
        coverFileId: String(r.coverFileId || ''),
        coverName: coverMap.get(String(r.coverFileId || '')) || '',
        dueAt: timeOf((r as { dueAt?: unknown }).dueAt),
        completedAt: timeOf((r as { completedAt?: unknown }).completedAt),
        createdAt: timeOf(r.createdAt),
        updatedAt: timeOf(r.updatedAt),
        publishedAt: timeOf(r.publishedAt),
      };
    });

    return { type, list, total, doneCount, undoneCount, page, pageSize, hasMore: page * pageSize < total };
  }

  /**
   * v1.4.2-2（需求）：待办列表的默认排序。
   *
   * 规则（两段拼成一份全局有序序列）：
   *   1) 未完成在前，已完成在后；
   *   2) 未完成里：设了截止时间的按「剩余时间」升序（剩得最少的排最前），
   *      没设截止时间的排在它们后面、按创建时间倒序；
   *   3) 已完成里：按创建时间升序（老完成的排前面）。
   *
   * 两个实现上的取舍：
   *   · **为什么两段查询**：两个分组要的次级排序方向相反（未完成按 createdAt DESC、
   *     已完成按 createdAt ASC），单条 orderBy 只能给一个方向；又不想为它写裸 SQL ——
   *     where 由分类 / 状态 / 搜索 / 子目录动态拼出来，改成字符串拼接等于把注入面重开。
   *   · **为什么未完成段在内存里排**：「剩余时间」= dueAt − publishedAt（与列表上那枚
   *     「剩 x 天」完全同一个口径，见 ArticleListPanel.dueLeft），它是两列相减，
   *     Prisma 的 orderBy 表达不了。所以只取 id + 三个时间列（不是整行，几百字节），
   *     排完再按 id 回表取当页的详情。数据量是「一个人的待办」，这点开销可以忽略；
   *     换成按 dueAt 直接排会快一点，但会出现「剩 6 天排在剩 4 天前面」的自相矛盾。
   * 分页按「全局下标」换算到两段里各自取，结果与单表连续分页完全等价。
   */
  private async listTodoDefault(
    where: Record<string, unknown>,
    page: number,
    pageSize: number,
    undoneTotal: number,
    doneTotal: number,
  ): Promise<Array<Record<string, unknown>>> {
    const skip = (page - 1) * pageSize;
    const undoneWhere = { ...where, done: false };
    const doneWhere = { ...where, done: true };

    /** 按给定 id 顺序回表取整行（findMany 不保证顺序，这里自己重排） */
    const rowsByIds = async (ids: string[]) => {
      if (!ids.length) return [] as Array<Record<string, unknown>>;
      const rows = (await prisma.article.findMany({
        where: { id: { in: ids } } as never,
        select: this.LIST_SELECT as never,
      })) as Array<Record<string, unknown>>;
      const map = new Map(rows.map((r) => [String(r.id), r]));
      return ids.map((id) => map.get(id)).filter(Boolean) as Array<Record<string, unknown>>;
    };
    /** 已完成段：一条 orderBy 就够，直接按 createdAt 升序分页 */
    const doneIds = async (s: number, t: number) => {
      const rows = await prisma.article.findMany({
        where: doneWhere as never,
        orderBy: [{ createdAt: 'asc' as const }],
        skip: s,
        take: t,
        select: { id: true },
      });
      return (rows as Array<{ id: string }>).map((r) => String(r.id));
    };
    /** 未完成段：按「剩余时间」升序（无截止的排后面），同分再按创建时间倒序 */
    const undoneIds = async (s: number, t: number) => {
      const rows = await prisma.article.findMany({
        where: undoneWhere as never,
        select: { id: true, dueAt: true, publishedAt: true, createdAt: true },
      });
      const base = (r: { publishedAt: Date | null; createdAt: Date }) => (r.publishedAt || r.createdAt).getTime();
      const left = (r: { dueAt: Date | null; publishedAt: Date | null; createdAt: Date }) =>
        r.dueAt ? r.dueAt.getTime() - base(r) : Number.POSITIVE_INFINITY;
      (rows as Array<{ id: string; dueAt: Date | null; publishedAt: Date | null; createdAt: Date }>).sort((a, b) => {
        /*
         * 注意判 NaN 而不是判 isFinite：Infinity - 有限值 得到的 ±Infinity 是**有效**比较结果
         * （没截止的自然排到后面），只有 Infinity - Infinity 才是 NaN ——
         * 那种情况才落到 createdAt 比较。写成 isFinite 会把「有没有截止」这一维整个丢掉。
         */
        const d = left(a) - left(b);
        if (!Number.isNaN(d) && d !== 0) return d;
        return b.createdAt.getTime() - a.createdAt.getTime();
      });
      return (rows as Array<{ id: string }>).slice(s, s + t).map((r) => String(r.id));
    };

    /* 整页都落在未完成段 */
    if (skip + pageSize <= undoneTotal) {
      return rowsByIds(await undoneIds(skip, pageSize));
    }
    /* 这一页已经进入已完成段 */
    if (skip >= undoneTotal) {
      return rowsByIds(await doneIds(skip - undoneTotal, pageSize));
    }
    /* 跨两段：先把未完成段的尾巴取完，再从已完成段开头补齐 */
    const tail = await rowsByIds(await undoneIds(skip, undoneTotal - skip));
    const rest = pageSize - tail.length;
    if (rest > 0 && doneTotal > 0) {
      tail.push(...(await rowsByIds(await doneIds(0, rest))));
    }
    return tail;
  }

  async getArticle(viewer: string, instanceId: string, id: string) {
    const row = await prisma.article.findFirst({
      where: { id, author: viewer, instanceId },
      include: {
        tabs: { orderBy: [{ sort: 'asc' }, { createdAt: 'asc' }] },
        tags: { include: { tag: { select: { id: true, name: true } } } },
        // v1.4.1.1：标记（一条内容只能有一个，关联表唯一键保证）
        markers: { include: { marker: { select: { id: true, name: true } } } },
      },
    });
    if (!row) return { error: '文章不存在' as string };
    let folderName = '';
    if (row.folderId) {
      const f = await prisma.articleFolder.findFirst({ where: { id: row.folderId }, select: { name: true } });
      folderName = String(f?.name || '');
    }
    let coverName = '';
    if (row.coverFileId) {
      const f = await prisma.fileRecord.findFirst({ where: { id: row.coverFileId }, select: { name: true } });
      coverName = String(f?.name || '');
    }
    const tabs = row.tabs.length
      ? row.tabs
      : // 兜底：历史脏数据没有页签时给一个空页签，前端不必处理「零页签」这种边角
        [{ id: '', title: '正文', content: String(row.content || ''), sort: 0, todoTotal: 0, todoDone: 0, wordCount: 0 }];
    /* v1.4.1.4：位置名称（locations 字典） */
    await attachLocationNames([row as any]);
    return {
      article: {
        id: String(row.id),
        type: String(row.type || 'article'),
        title: String(row.title || ''),
        excerpt: String(row.excerpt || ''),
        note: String(row.note || ''),
        content: String(row.content || ''),
        coverFileId: String(row.coverFileId || ''),
        coverName,
        folderId: String(row.folderId || ''),
        folderName,
        status: String(row.status || 'draft'),
        done: !!row.done,
        views: asInt(row.views),
        comments: asInt(row.comments),
        wordCount: asInt(row.wordCount),
        todoTotal: asInt(row.todoTotal),
        todoDone: asInt(row.todoDone),
        version: asInt(row.version, 1),
        author: String(row.author || ''),
        /* v1.4.1.1：待办编辑区改成笔记样式后，标题栏要显示心情 / 天气 / 标记 */
        mood: String((row as { mood?: string }).mood || ''),
        moodName: String((row as { moodName?: string }).moodName || ''),
        weather: String((row as { weather?: string }).weather || ''),
        weatherName: String((row as { weatherName?: string }).weatherName || ''),
        markerName: String((row as { markers?: { marker?: { name?: string } }[] }).markers?.[0]?.marker?.name || ''),
        /* v1.4.1.4：位置名称（待办编辑区标题栏「位置」；locations 字典） */
        location: String((row as { placeName?: string }).placeName || ''),
        /* v1.4.1.1：待办截止时间（0 = 未设） */
        dueAt: timeOf(row.dueAt),
        createdAt: timeOf(row.createdAt),
        updatedAt: timeOf(row.updatedAt),
        publishedAt: timeOf(row.publishedAt),
        metas: safeParse(row.metas, {}),
        tags: row.tags.map((t) => String(t.tag?.name || '')).filter(Boolean),
        tabs: tabs.map((t) => ({
          id: String(t.id || ''),
          title: String(t.title || ''),
          content: String(t.content || ''),
          sort: asInt(t.sort),
          todoTotal: asInt((t as { todoTotal?: number }).todoTotal),
          todoDone: asInt((t as { todoDone?: number }).todoDone),
          wordCount: asInt((t as { wordCount?: number }).wordCount),
        })),
      },
    };
  }

  // ==========================================================
  //  新建 / 保存
  // ==========================================================

  /**
   * 新建文章。
   * 需求：新建待办时自动把类型写成 todo，新建导航写成 nav，其余为普通文章。
   * 类型由调用方（对应入口）传入，服务端只做归一与校验。
   */
  async createArticle(
    viewer: string,
    instanceId: string,
    input: { type?: unknown; folderId?: unknown; title?: unknown; content?: unknown; status?: unknown },
  ) {
    const type = normalizeArticleType(input.type);
    const title = String(input.title ?? '').trim().slice(0, MAX_ARTICLE_TITLE);
    const folderId = String(input.folderId ?? '');
    if (folderId) {
      const f = await prisma.articleFolder.findFirst({ where: { id: folderId, author: viewer, instanceId, type } });
      if (!f) return { error: '分类不存在' as string };
    }
    const content = String(input.content ?? '');
    const stat = countTodoTasks(content);
    /*
     * v1.4.1（需求）：待办没有「草稿」这一说 —— 新建即发布。
     * 文章仍然从草稿起步（作者通常还要写摘要 / 选封面）。
     *
     * 待办这里**不看前端传的 status**：待办有多个创建入口（列表页、发布页、
     * 右键菜单…），逐个入口保证传 published 太脆，漏一个就会冒出「草稿待办」。
     * 收口在服务端，任何入口新建待办都是已发布。
     */
    const asked = String(input.status ?? '').trim();
    const status = type === 'todo' ? 'published' : asked === 'published' ? 'published' : 'draft';
    const article = await prisma.article.create({
      data: {
        type,
        title,
        content,
        folderId,
        author: viewer,
        instanceId,
        status,
        publishedAt: status === 'published' ? new Date() : null,
        wordCount: countArticleWords(content),
        todoTotal: stat.total,
        todoDone: stat.done,
        tabs: {
          create: [
            {
              title: '正文',
              content,
              sort: 0,
              todoTotal: stat.total,
              todoDone: stat.done,
              wordCount: countArticleWords(content),
            },
          ],
        },
      },
      include: { tabs: { orderBy: [{ sort: 'asc' }] } },
    });
    appLog.info('article', `新建${type === 'todo' ? '待办' : type === 'nav' ? '导航' : '文章'} ${article.id}（${viewer}@${instanceId || 'default'}）`);
    return { id: String(article.id), type, tabs: article.tabs.map((t) => ({ id: String(t.id), title: String(t.title || ''), content: String(t.content || ''), sort: asInt(t.sort) })) };
  }

  /**
   * 保存元信息（标题 / 摘要 / 备注 / 封面 / 分类 / 状态 / 待办勾选）。
   * 带 version 时做乐观锁：期望版本与库内不一致直接返回冲突，不静默覆盖。
   */
  async updateArticle(
    viewer: string,
    instanceId: string,
    id: string,
    input: {
      title?: unknown;
      excerpt?: unknown;
      note?: unknown;
      coverFileId?: unknown;
      folderId?: unknown;
      status?: unknown;
      done?: unknown;
      version?: unknown;
      /* v1.4.1.1：待办编辑区的标题栏字段（心情 / 天气 / 标记） */
      mood?: unknown;
      moodName?: unknown;
      weather?: unknown;
      weatherName?: unknown;
      markerName?: unknown;
      /* v1.4.1.4：位置名称（待办编辑区；空串 = 清空，不传 = 保持原值） */
      location?: unknown;
      /* v1.4.1.1：截止时间（时间戳；0 / null = 清除） */
      dueAt?: unknown;
    },
  ) {
    const row = await prisma.article.findFirst({ where: { id, author: viewer, instanceId } });
    if (!row) return { error: '文章不存在' as string };
    const expect = input.version === undefined || input.version === null ? null : asInt(input.version, -1);
    if (expect !== null && expect !== asInt(row.version, 1)) {
      appLog.warn('article', `保存冲突：文章 ${id} 期望版本 ${expect}，库内 ${row.version}`);
      return { conflict: true as const, version: asInt(row.version, 1), error: '内容已在别处更新' };
    }
    const data: Record<string, unknown> = {};
    if (input.title !== undefined) data.title = String(input.title ?? '').trim().slice(0, MAX_ARTICLE_TITLE);
    if (input.excerpt !== undefined) data.excerpt = String(input.excerpt ?? '').slice(0, MAX_ARTICLE_EXCERPT);
    if (input.note !== undefined) data.note = String(input.note ?? '').slice(0, MAX_ARTICLE_NOTE);
    if (input.coverFileId !== undefined) data.coverFileId = String(input.coverFileId ?? '');
    if (input.folderId !== undefined) {
      const fid = String(input.folderId ?? '');
      if (fid) {
        const f = await prisma.articleFolder.findFirst({ where: { id: fid, author: viewer, instanceId, type: row.type } });
        if (!f) return { error: '分类不存在' as string };
      }
      data.folderId = fid;
    }
    /*
     * v1.4.2-2（需求）：待办「完成时间」。
     * done 与 completedAt 是一对：勾上写当前时间，取消勾清空，再次勾上重新写。
     * 只认「值真的变了」——列表每次点勾都会把 done 传上来，值相同时不该刷新时间。
     * 正文任务项不再反推 done（见 saveTabs），所以这两个字段只在人工勾选时变。
     */
    if (input.done !== undefined) {
      const nextDone = !!input.done;
      data.done = nextDone;
      if (nextDone !== !!row.done) data.completedAt = nextDone ? new Date() : null;
    }
    /* v1.4.1.1：心情 / 天气（与笔记同一套 key / 名称，只有传了才写） */
    if (input.mood !== undefined) data.mood = String(input.mood ?? '').slice(0, 40);
    if (input.moodName !== undefined) data.moodName = String(input.moodName ?? '').slice(0, 60);
    if (input.weather !== undefined) data.weather = String(input.weather ?? '').slice(0, 40);
    if (input.weatherName !== undefined) data.weatherName = String(input.weatherName ?? '').slice(0, 60);
    /* v1.4.1.4：位置 —— 只存 locationId，名称进 locations 字典（与笔记同一套规则） */
    if (input.location !== undefined) {
      const name = String(input.location ?? '').trim().slice(0, 80);
      /* v1.4.1.5：字典按来源类型分家 —— 文章记 article、待办记 todo */
      const locType = String(row.type) === 'todo' ? LOCATION_TYPE.todo : LOCATION_TYPE.article;
      const loc = name ? await findOrCreateLocation(name, instanceId, viewer, locType) : null;
      data.locationId = loc ? loc.id : '';
    }
    /* v1.4.1.1：截止时间 —— 0 / 空 / 非法值一律按「不设截止」写 null */
    if (input.dueAt !== undefined) {
      const ts = Number(input.dueAt);
      data.dueAt = Number.isFinite(ts) && ts > 0 ? new Date(ts) : null;
    }
    if (input.status !== undefined) {
      const status = normalizeArticleStatus(input.status);
      data.status = status;
      if (status === 'published' && !row.publishedAt) data.publishedAt = new Date();
    }
    data.version = asInt(row.version, 1) + 1;
    const updated = await prisma.article.update({ where: { id }, data: data as never });
    /*
     * v1.4.1.1：标记（单选）—— 写 markers 表 + article_markers 关联。
     * 与笔记同一套「传了才改」规则：编辑器普通自动保存不带 markerName，
     * 不能把已经设好的标记清掉；传空串才代表清空。
     */
    if (input.markerName !== undefined) {
      try {
        const name = String(input.markerName ?? '').trim().slice(0, 120);
        const markerType = String(row.type || 'article');
        const marker = name ? await findOrCreateMarker(name, instanceId, viewer, markerType) : null;
        await prisma.articleMarker.deleteMany({ where: { articleId: id } });
        if (marker) await prisma.articleMarker.create({ data: { articleId: id, markerId: marker.id } });
      } catch (e) {
        appLog.warn('article', `保存标记失败：文章 ${id}`);
      }
    }
    return {
      id: String(updated.id),
      version: asInt(updated.version, 1),
      updatedAt: timeOf(updated.updatedAt),
      status: String(updated.status || ''),
      done: !!updated.done,
      folderId: String(updated.folderId || ''),
      title: String(updated.title || ''),
      dueAt: timeOf(updated.dueAt),
    };
  }

  /**
   * 批量保存页签（正文真源）。
   *
   * 入参 tabs 的顺序就是页签顺序；id 为空 = 新增，缺省的旧页签 = 删除。
   * 保存后一次性重算：镜像正文（第一个页签）、总字数、待办完成率。
   */
  async saveTabs(
    viewer: string,
    instanceId: string,
    id: string,
    input: { tabs?: unknown; version?: unknown },
  ) {
    const row = await prisma.article.findFirst({ where: { id, author: viewer, instanceId } });
    if (!row) return { error: '文章不存在' as string };
    const expect = input.version === undefined || input.version === null ? null : asInt(input.version, -1);
    if (expect !== null && expect !== asInt(row.version, 1)) {
      appLog.warn('article', `页签保存冲突：文章 ${id} 期望版本 ${expect}，库内 ${row.version}`);
      return { conflict: true as const, version: asInt(row.version, 1), error: '内容已在别处更新' };
    }
    const raw = Array.isArray(input.tabs) ? input.tabs : [];
    if (!raw.length) return { error: '至少保留一个页签' as string };
    if (raw.length > MAX_ARTICLE_TABS) return { error: `页签最多 ${MAX_ARTICLE_TABS} 个` as string };

    const incoming = raw.slice(0, MAX_ARTICLE_TABS).map((t, i) => {
      const o = (t || {}) as Record<string, unknown>;
      const content = String(o.content ?? '');
      if (content.length > MAX_TAB_CONTENT) throw new Error('单个页签正文过长');
      const stat = countTodoTasks(content);
      return {
        id: String(o.id ?? ''),
        title: String(o.title ?? '').trim().slice(0, MAX_TAB_TITLE) || `页签 ${i + 1}`,
        content,
        sort: i * 10,
        todoTotal: stat.total,
        todoDone: stat.done,
        wordCount: countArticleWords(content),
      };
    });

    const existing = await prisma.articleTab.findMany({ where: { articleId: id }, select: { id: true } });
    const existingIds = new Set(existing.map((t) => String(t.id)));
    const keepIds = new Set(incoming.map((t) => t.id).filter((x) => x && existingIds.has(x)));

    let wordCount = 0;
    let todoTotal = 0;
    let todoDone = 0;
    for (const t of incoming) {
      wordCount += t.wordCount;
      todoTotal += t.todoTotal;
      todoDone += t.todoDone;
    }

    await prisma.$transaction(async (tx) => {
      // 1) 删掉本次没提交的旧页签
      const removeIds = [...existingIds].filter((x) => !keepIds.has(x));
      if (removeIds.length) await tx.articleTab.deleteMany({ where: { id: { in: removeIds } } });
      // 2) 逐条 upsert（id 属于本篇才更新，防止跨文章改别人的页签）
      for (const t of incoming) {
        if (t.id && keepIds.has(t.id)) {
          await tx.articleTab.update({
            where: { id: t.id },
            data: {
              title: t.title,
              content: t.content,
              sort: t.sort,
              todoTotal: t.todoTotal,
              todoDone: t.todoDone,
              wordCount: t.wordCount,
            },
          });
        } else {
          await tx.articleTab.create({
            data: {
              articleId: id,
              title: t.title,
              content: t.content,
              sort: t.sort,
              todoTotal: t.todoTotal,
              todoDone: t.todoDone,
              wordCount: t.wordCount,
            },
          });
        }
      }
      // 3) 回写镜像正文与聚合统计
      await tx.article.update({
        where: { id },
        data: {
          content: incoming[0].content,
          wordCount,
          todoTotal,
          todoDone,
          /*
           * v1.4.2-2（需求）：正文任务项**不再反推**整篇的 done。
           * 原来「全部勾完 → 自动把待办标成完成」，于是用户在编辑页勾完最后一项，
           * 列表里的勾选框会自己亮起来，和他在列表上的手动勾选互相打架。
           * 现在 done 是纯人工标记，只由 updateArticle 写（那里同时维护 completedAt）。
           * todoTotal / todoDone 仍照常统计 —— 列表的完成率圆环还要用。
           */
          version: asInt(row.version, 1) + 1,
        },
      });
    });

    const tabs = await prisma.articleTab.findMany({ where: { articleId: id }, orderBy: [{ sort: 'asc' }, { createdAt: 'asc' }] });
    const fresh = await prisma.article.findFirst({ where: { id }, select: { version: true, updatedAt: true, done: true, content: true } });
    return {
      tabs: tabs.map((t) => ({
        id: String(t.id),
        title: String(t.title || ''),
        content: String(t.content || ''),
        sort: asInt(t.sort),
        todoTotal: asInt(t.todoTotal),
        todoDone: asInt(t.todoDone),
        wordCount: asInt(t.wordCount),
      })),
      wordCount,
      todoTotal,
      todoDone,
      version: asInt(fresh?.version, 1),
      updatedAt: timeOf(fresh?.updatedAt),
      done: !!fresh?.done,
    };
  }

  // ==========================================================
  //  历史快照（v1.4.2-2）
  //  ----------------------------------------------------------
  //  与 note_histories 同一套策略（定时压、内容相同跳过、每篇留最近 100 条），
  //  区别是文章 / 待办的正文真源在 article_tabs：只存当前页的 markdown
  //  会让「恢复」把别的页签丢掉，所以整份页签快照进 tabs（JSON）。
  // ==========================================================

  /** 历史里的 tabs 列是 JSON 字符串，解析失败一律按空数组（坏一行不该让整页 500） */
  private parseHistoryTabs(raw: unknown): unknown {
    try {
      const v = JSON.parse(String(raw || '[]'));
      return Array.isArray(v) ? v : [];
    } catch (e) {
      return [];
    }
  }

  /** 归一化历史里的页签快照：只留 title / content / sort，丢掉运行时的 id */
  private normHistoryTabs(raw: unknown): Array<{ title: string; content: string; sort: number }> {
    const arr = Array.isArray(raw) ? raw : [];
    return arr.slice(0, MAX_ARTICLE_TABS).map((t, i) => {
      const o = (t || {}) as Record<string, unknown>;
      return {
        title: String(o.title ?? '').trim().slice(0, MAX_TAB_TITLE) || `页签 ${i + 1}`,
        content: String(o.content ?? '').slice(0, MAX_TAB_CONTENT),
        sort: i * 10,
      };
    });
  }

  /**
   * 追加一条历史快照。
   *
   * 与最近一条**页签全量**相同就跳过 —— 定时器每 3 分钟一次，
   * 用户没改内容时不该往库里堆重复行。
   * 全部页签都为空也不记（新建后还没写东西）。
   */
  async pushHistory(
    viewer: string,
    instanceId: string,
    id: string,
    input: { title?: unknown; content?: unknown; tabs?: unknown; version?: unknown } = {},
  ) {
    const row = await prisma.article.findFirst({
      where: { id, author: viewer, instanceId },
      select: {
        id: true,
        type: true,
        title: true,
        version: true,
        tabs: { orderBy: [{ sort: 'asc' }, { createdAt: 'asc' }], select: { title: true, content: true, sort: true } },
      },
    });
    if (!row) return { error: '内容不存在' };

    const tabs = this.normHistoryTabs(Array.isArray(input.tabs) ? input.tabs : row.tabs);
    if (!tabs.some((t) => String(t.content || '').trim())) return { ok: true, skipped: true };
    const tabsJson = JSON.stringify(tabs);

    const last = await prisma.articleHistory.findFirst({
      where: { articleId: id },
      orderBy: { createdAt: 'desc' },
      select: { tabs: true },
    });
    if (last && String(last.tabs || '') === tabsJson) return { ok: true, skipped: true };

    const preview = String(input.content ?? tabs[0]?.content ?? '');
    const created = await prisma.articleHistory.create({
      data: {
        articleId: id,
        title: String(input.title ?? row.title ?? '').slice(0, MAX_ARTICLE_TITLE),
        tabs: tabsJson,
        content: preview,
        charCount: countArticleWords(tabs.map((t) => t.content).join('\n')),
        version: asInt(input.version, asInt(row.version, 1)),
        author: viewer,
        instanceId,
      },
    });

    const overflow = await prisma.articleHistory.findMany({
      where: { articleId: id },
      orderBy: { createdAt: 'desc' },
      skip: MAX_HISTORY,
      select: { id: true },
    });
    if (overflow.length) {
      await prisma.articleHistory.deleteMany({ where: { id: { in: overflow.map((o) => o.id) } } });
    }
    return { id: created.id, createdAt: timeOf(created.createdAt) };
  }

  /** 历史列表（不含正文，列表只要时间 / 字数 / 版本） */
  async listHistory(viewer: string, instanceId: string, id: string) {
    const row = await prisma.article.findFirst({ where: { id, author: viewer, instanceId }, select: { id: true } });
    if (!row) return { error: '内容不存在' };
    const rows = await prisma.articleHistory.findMany({
      where: { articleId: id },
      orderBy: { createdAt: 'desc' },
      take: MAX_HISTORY,
      select: { id: true, title: true, charCount: true, version: true, createdAt: true },
    });
    return {
      items: rows.map((r) => ({
        id: r.id,
        title: r.title,
        charCount: r.charCount,
        version: r.version,
        createdAt: timeOf(r.createdAt),
      })),
      max: MAX_HISTORY,
    };
  }

  /** 单条快照详情（含页签全量，点开某一条时用） */
  async getHistory(viewer: string, instanceId: string, id: string, hid: string) {
    const row = await prisma.article.findFirst({ where: { id, author: viewer, instanceId }, select: { id: true } });
    if (!row) return { error: '内容不存在' };
    const h = await prisma.articleHistory.findFirst({ where: { id: hid, articleId: id } });
    if (!h) return { error: '历史记录不存在（可能已被更早的记录挤出保留范围）' };
    return {
      id: h.id,
      title: h.title,
      content: h.content,
      tabs: this.parseHistoryTabs(h.tabs),
      charCount: h.charCount,
      version: h.version,
      createdAt: timeOf(h.createdAt),
    };
  }

  /**
   * 用某一版历史覆盖当前内容。
   *
   * 恢复本身也要能撤回 —— 先把**当前**页签压一条历史再覆盖。
   * 覆盖走「先删后建」而不是 upsert：快照里没有 id，历史版本可能是页签增删之前的形态，
   * 按 id 对齐只会留下一堆本该删掉的旧页签。
   */
  async restoreHistory(viewer: string, instanceId: string, id: string, hid: string) {
    const row = await prisma.article.findFirst({
      where: { id, author: viewer, instanceId },
      select: {
        id: true,
        title: true,
        version: true,
        type: true,
        tabs: { orderBy: [{ sort: 'asc' }, { createdAt: 'asc' }], select: { title: true, content: true, sort: true } },
      },
    });
    if (!row) return { error: '内容不存在' };
    const h = await prisma.articleHistory.findFirst({ where: { id: hid, articleId: id } });
    if (!h) return { error: '历史记录不存在' };

    const snap = this.normHistoryTabs(this.parseHistoryTabs(h.tabs));
    if (!snap.length) return { error: '这一版历史没有可恢复的正文' };

    /* 先存当前，恢复也能再恢复回来 */
    await this.pushHistory(viewer, instanceId, id, {
      title: row.title,
      tabs: row.tabs,
      content: row.tabs[0]?.content || '',
    });

    const next = await prisma.$transaction(async (tx) => {
      await tx.articleTab.deleteMany({ where: { articleId: id } });
      let wordCount = 0;
      let todoTotal = 0;
      let todoDone = 0;
      for (let i = 0; i < snap.length; i += 1) {
        const t = snap[i];
        const stat = countTodoTasks(t.content);
        const wc = countArticleWords(t.content);
        wordCount += wc;
        todoTotal += stat.total;
        todoDone += stat.done;
        await tx.articleTab.create({
          data: {
            articleId: id,
            title: t.title,
            content: t.content,
            sort: i * 10,
            todoTotal: stat.total,
            todoDone: stat.done,
            wordCount: wc,
          },
        });
      }
      return tx.article.update({
        where: { id },
        data: {
          content: snap[0].content,
          title: h.title || String(row.title || ''),
          wordCount,
          todoTotal,
          todoDone,
          version: asInt(row.version, 1) + 1,
        },
        select: { version: true, updatedAt: true, done: true },
      });
    });

    appLog.info('article', `${row.type === 'todo' ? '待办' : '文章'} ${id} 恢复到历史 ${hid}`);
    return {
      version: asInt(next.version, 1),
      title: h.title || '',
      tabs: snap,
      done: !!next.done,
      updatedAt: timeOf(next.updatedAt),
    };
  }

  // ==========================================================
  //  标签
  // ==========================================================

  /** 候选标签（当前账户在该内容类型下用过的全部标签，按使用次数降序） */
  async tagCandidates(viewer: string, instanceId: string, typeRaw: unknown) {
    const type = normalizeArticleType(typeRaw);
    const scope = tagScope(instanceId, type, viewer);
    const tags = await prisma.tag.findMany({
      where: { ...scope },
      orderBy: [{ createdAt: 'asc' }],
      select: { id: true, name: true },
    });
    const counts = await prisma.articleTag.groupBy({
      by: ['tagId'],
      where: { article: { author: viewer, instanceId, type } },
      _count: { _all: true },
    });
    const countMap = new Map((counts as Array<{ tagId: string; _count: { _all: number } }>).map((c) => [String(c.tagId), Number(c._count?._all || 0)]));
    return tags
      .map((t) => ({ id: String(t.id), name: String(t.name || ''), count: countMap.get(String(t.id)) || 0 }))
      .filter((t) => t.name)
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  }

  /** 设置文章标签（全量覆盖：前端提交最终名单） */
  async setTags(viewer: string, instanceId: string, id: string, rawNames: unknown) {
    const row = await prisma.article.findFirst({ where: { id, author: viewer, instanceId } });
    if (!row) return { error: '文章不存在' as string };
    const names = normalizeTagNames(rawNames).slice(0, MAX_TAGS_PER_NOTE);
    const tagIds: string[] = [];
    for (const name of names) {
      const tag = await findOrCreateTag(name, instanceId, viewer, String(row.type || 'article'));
      tagIds.push(String(tag.id));
    }
    await prisma.$transaction(async (tx) => {
      await tx.articleTag.deleteMany({ where: { articleId: id } });
      for (const tagId of tagIds) {
        await tx.articleTag.create({ data: { articleId: id, tagId } }).catch(() => undefined);
      }
    });
    return { tags: names };
  }

  // ==========================================================
  //  回收站
  // ==========================================================

  async deleteArticle(viewer: string, instanceId: string, id: string) {
    const row = await prisma.article.findFirst({ where: { id, author: viewer, instanceId } });
    if (!row) return { error: '文章不存在' as string };
    await prisma.article.update({ where: { id }, data: { status: 'deleted', deletedAt: new Date() } });
    appLog.info('article', `${row.type === 'todo' ? '待办' : '文章'}进回收站：${id}（${row.title || '无标题'}）`);
    return { ok: true };
  }

  async restoreArticle(viewer: string, instanceId: string, id: string) {
    const row = await prisma.article.findFirst({ where: { id, author: viewer, instanceId } });
    if (!row) return { error: '文章不存在' as string };
    // 原分类可能已被删除 → 恢复到未分类，避免出现「挂在不存在分类下」的脏数据
    let folderId = String(row.folderId || '');
    if (folderId) {
      const f = await prisma.articleFolder.findFirst({ where: { id: folderId }, select: { id: true } });
      if (!f) folderId = '';
    }
    await prisma.article.update({
      where: { id },
      data: { status: 'draft', deletedAt: null, folderId },
    });
    return { ok: true };
  }

  async purgeArticle(viewer: string, instanceId: string, id: string) {
    const row = await prisma.article.findFirst({ where: { id, author: viewer, instanceId } });
    if (!row) return { error: '文章不存在' as string };
    /* v1.4.2-2：历史表没有外键（与 note_histories 一致），彻底删除时手动清干净 */
    await prisma.articleHistory.deleteMany({ where: { articleId: id } });
    await prisma.article.delete({ where: { id } });
    appLog.info('article', `彻底删除文章 ${id}（${row.title || '无标题'}）`);
    return { ok: true };
  }
}
