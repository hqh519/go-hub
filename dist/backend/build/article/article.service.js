"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.ArticleService = void 0;
const common_1 = require("@nestjs/common");
const prisma_1 = require("../common/prisma");
const app_log_1 = require("../common/app-log");
const tags_1 = require("../common/tags");
const markers_1 = require("../common/markers");
const locations_1 = require("../common/locations");
const notes_util_1 = require("../notes/notes.util");
const article_util_1 = require("./article.util");
function asInt(v, d = 0) {
    const n = Number(v);
    return Number.isFinite(n) ? Math.trunc(n) : d;
}
const MAX_HISTORY = 100;
const REPEAT_UNITS = ['day', 'week', 'month', 'quarter', 'year'];
const MAX_REPEAT_PER_SOURCE = 12;
const MAX_REPEAT_PER_CALL = 40;
function normalizeRepeatUnit(v) {
    const s = String(v ?? '').trim().toLowerCase();
    return REPEAT_UNITS.includes(s) ? s : '';
}
function addRepeatInterval(base, every, unit) {
    const d = new Date(base.getTime());
    const n = Math.max(1, asInt(every, 1));
    if (unit === 'day') {
        d.setDate(d.getDate() + n);
        return d;
    }
    if (unit === 'week') {
        d.setDate(d.getDate() + n * 7);
        return d;
    }
    const months = unit === 'month' ? n : unit === 'quarter' ? n * 3 : n * 12;
    const day = d.getDate();
    d.setDate(1);
    d.setMonth(d.getMonth() + months);
    const lastDay = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
    d.setDate(Math.min(day, lastDay));
    return d;
}
function repeatAnchorOf(row) {
    return row.dueAt || row.publishedAt || row.createdAt;
}
function nextRepeatFrom(anchor, every, unit, now) {
    let next = addRepeatInterval(anchor, every, unit);
    let guard = 0;
    while (next.getTime() <= now.getTime() && guard < 240) {
        next = addRepeatInterval(next, every, unit);
        guard += 1;
    }
    return next;
}
function timeOf(v) {
    if (!v)
        return 0;
    const t = v instanceof Date ? v.getTime() : new Date(String(v)).getTime();
    return Number.isFinite(t) ? t : 0;
}
let ArticleService = class ArticleService {
    repeatLock = Promise.resolve();
    LIST_SELECT = {
        id: true,
        type: true,
        title: true,
        excerpt: true,
        content: true,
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
        dueAt: true,
        completedAt: true,
        repeatEvery: true,
        repeatUnit: true,
        createdAt: true,
        updatedAt: true,
        publishedAt: true,
    };
    async listFolders(viewer, instanceId, typeRaw) {
        const type = (0, article_util_1.normalizeArticleType)(typeRaw);
        const where = { author: viewer, instanceId, type };
        const [folders, rows] = await Promise.all([
            prisma_1.prisma.articleFolder.findMany({ where, orderBy: [{ sort: 'asc' }, { createdAt: 'asc' }] }),
            prisma_1.prisma.article.groupBy({
                by: ['folderId', 'done'],
                where: { author: viewer, instanceId, type, status: { not: 'deleted' } },
                _count: { _all: true },
            }),
        ]);
        const direct = new Map();
        const directDone = new Map();
        for (const r of rows) {
            const key = String(r.folderId || '');
            const n = Number(r._count?._all || 0);
            direct.set(key, (direct.get(key) || 0) + n);
            if (r.done)
                directDone.set(key, (directDone.get(key) || 0) + n);
        }
        const nodes = folders.map((f) => ({
            id: String(f.id),
            name: String(f.name || ''),
            parentId: String(f.parentId || ''),
            sort: asInt(f.sort),
            type: String(f.type || type),
            directCount: direct.get(String(f.id)) || 0,
            directDone: directDone.get(String(f.id)) || 0,
            doneCount: 0,
            totalCount: 0,
            createdAt: timeOf(f.createdAt),
        }));
        const byId = new Map(nodes.map((n) => [n.id, n]));
        for (const n of nodes) {
            n.totalCount = n.directCount;
            n.doneCount = n.directDone;
        }
        for (const n of nodes) {
            let cur = n.parentId ? byId.get(n.parentId) : undefined;
            let guard = 0;
            while (cur && guard < 64) {
                cur.totalCount += n.directCount;
                cur.doneCount += n.directDone;
                cur = cur.parentId ? byId.get(cur.parentId) : undefined;
                guard += 1;
            }
        }
        const total = nodes.reduce((s, n) => s + n.directCount, 0) + (direct.get('') || 0);
        const doneTotal = nodes.reduce((s, n) => s + n.directDone, 0) + (directDone.get('') || 0);
        return {
            type,
            nodes,
            unfiled: direct.get('') || 0,
            unfiledDone: directDone.get('') || 0,
            total,
            doneTotal,
        };
    }
    async createFolder(viewer, instanceId, input) {
        const type = (0, article_util_1.normalizeArticleType)(input.type);
        const name = String(input.name ?? '').trim().slice(0, 60) || '新建分类';
        const parentId = String(input.parentId ?? '');
        if (parentId) {
            const parent = await prisma_1.prisma.articleFolder.findFirst({ where: { id: parentId, author: viewer, instanceId, type } });
            if (!parent)
                return { error: '上级分类不存在' };
        }
        const max = await prisma_1.prisma.articleFolder.aggregate({
            where: { author: viewer, instanceId, type, parentId },
            _max: { sort: true },
        });
        const folder = await prisma_1.prisma.articleFolder.create({
            data: { type, name, parentId, author: viewer, instanceId, sort: asInt(max._max.sort) + 10 },
        });
        app_log_1.appLog.info('article', `新建分类「${name}」（${viewer}@${instanceId || 'default'} · ${type}）`);
        return { folder: this.folderOut(folder) };
    }
    folderOut(f) {
        return {
            id: String(f.id),
            type: String(f.type || ''),
            name: String(f.name || ''),
            parentId: String(f.parentId || ''),
            sort: asInt(f.sort),
            createdAt: timeOf(f.createdAt),
        };
    }
    async updateFolder(viewer, instanceId, id, input) {
        const type = (0, article_util_1.normalizeArticleType)(input.type);
        const row = await prisma_1.prisma.articleFolder.findFirst({ where: { id, author: viewer, instanceId, type } });
        if (!row)
            return { error: '分类不存在' };
        const data = {};
        if (input.name !== undefined) {
            const name = String(input.name ?? '').trim().slice(0, 60);
            if (!name)
                return { error: '分类名称不能为空' };
            data.name = name;
        }
        if (input.parentId !== undefined) {
            const pid = String(input.parentId ?? '');
            if (pid === id)
                return { error: '不能把分类挂到自己下面' };
            if (pid) {
                const all = await prisma_1.prisma.articleFolder.findMany({ where: { author: viewer, instanceId, type } });
                const byId = new Map(all.map((f) => [String(f.id), String(f.parentId || '')]));
                let cur = pid;
                let guard = 0;
                while (cur && guard < 128) {
                    if (cur === id)
                        return { error: '不能把分类挂到自己的子孙下面' };
                    cur = byId.get(cur) || '';
                    guard += 1;
                }
                const target = await prisma_1.prisma.articleFolder.findFirst({ where: { id: pid, author: viewer, instanceId, type } });
                if (!target)
                    return { error: '目标分类不存在' };
            }
            data.parentId = pid;
        }
        if (input.sort !== undefined)
            data.sort = asInt(input.sort);
        const folder = await prisma_1.prisma.articleFolder.update({ where: { id }, data: data });
        app_log_1.appLog.info('article', `更新分类 ${id}：${JSON.stringify(data)}`);
        return { folder: this.folderOut(folder) };
    }
    async deleteFolder(viewer, instanceId, id, typeRaw) {
        const type = (0, article_util_1.normalizeArticleType)(typeRaw);
        const row = await prisma_1.prisma.articleFolder.findFirst({ where: { id, author: viewer, instanceId, type } });
        if (!row)
            return { error: '分类不存在' };
        const [movedFolders, movedArticles] = await Promise.all([
            prisma_1.prisma.articleFolder.updateMany({ where: { parentId: id, author: viewer, instanceId, type }, data: { parentId: row.parentId } }),
            prisma_1.prisma.article.updateMany({ where: { folderId: id, author: viewer, instanceId, type }, data: { folderId: '' } }),
        ]);
        await prisma_1.prisma.articleFolder.delete({ where: { id } });
        app_log_1.appLog.info('article', `删除分类「${row.name}」：上浮子分类 ${movedFolders.count} 个 / 文章 ${movedArticles.count} 篇改为未分类`);
        return { ok: true, movedFolders: movedFolders.count, movedArticles: movedArticles.count };
    }
    async reorderFolders(viewer, instanceId, typeRaw, parentId, ids) {
        const type = (0, article_util_1.normalizeArticleType)(typeRaw);
        const list = Array.isArray(ids) ? ids.map((x) => String(x)) : [];
        let sort = 10;
        for (const id of list) {
            await prisma_1.prisma.articleFolder.updateMany({
                where: { id, author: viewer, instanceId, type, parentId: String(parentId || '') },
                data: { sort },
            });
            sort += 10;
        }
        return { ok: true };
    }
    async changeFolderInstance(viewer, instanceId, id, toInstanceIdRaw) {
        const from = String(instanceId || '');
        const to = String(toInstanceIdRaw ?? '');
        if (to === from)
            return { error: '已经是当前实例' };
        const row = await prisma_1.prisma.articleFolder.findFirst({
            where: { id, author: viewer, instanceId: from },
            select: { id: true, name: true, type: true, parentId: true },
        });
        if (!row)
            return { error: '分类不存在' };
        const type = (0, article_util_1.normalizeArticleType)(row.type);
        const ids = await this.collectFolderIds(viewer, from, type, id);
        const [folders, articles] = await prisma_1.prisma.$transaction([
            prisma_1.prisma.articleFolder.updateMany({ where: { id: { in: ids }, author: viewer, instanceId: from }, data: { instanceId: to } }),
            prisma_1.prisma.article.updateMany({
                where: { author: viewer, instanceId: from, type, folderId: { in: ids } },
                data: { instanceId: to },
            }),
        ]);
        await prisma_1.prisma.articleFolder.update({ where: { id }, data: { parentId: '' } });
        app_log_1.appLog.info('article', `分类「${row.name}」更改实例：${from || '默认'} → ${to || '默认'}（分类 ${folders.count} / 内容 ${articles.count}）`);
        return { ok: true, folders: folders.count, articles: articles.count, instanceId: to };
    }
    async collectFolderIds(viewer, instanceId, type, rootId) {
        const all = await prisma_1.prisma.articleFolder.findMany({ where: { author: viewer, instanceId, type }, select: { id: true, parentId: true } });
        const children = new Map();
        for (const f of all) {
            const p = String(f.parentId || '');
            const arr = children.get(p);
            if (arr)
                arr.push(String(f.id));
            else
                children.set(p, [String(f.id)]);
        }
        const out = [];
        const queue = [rootId];
        let guard = 0;
        while (queue.length && guard < 5000) {
            const cur = queue.shift();
            out.push(cur);
            for (const c of children.get(cur) || [])
                queue.push(c);
            guard += 1;
        }
        return out;
    }
    async listArticles(input) {
        const { viewer, instanceId } = input;
        const type = (0, article_util_1.normalizeArticleType)(input.type);
        if (type === 'todo')
            await this.ensureRepeats(viewer, instanceId);
        const page = Math.max(1, asInt(input.page, 1));
        const pageSize = Math.min(200, Math.max(1, asInt(input.pageSize, 30)));
        const where = { author: viewer, instanceId, type };
        const status = String(input.status ?? '');
        where.status = status === 'deleted' ? 'deleted' : { not: 'deleted' };
        if (status === 'draft')
            where.status = 'draft';
        if (status === 'published')
            where.status = 'published';
        const folderId = String(input.folderId ?? '');
        if (folderId === '__unfiled')
            where.folderId = '';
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
        const asc = String(input.order || '').toLowerCase() === 'asc';
        const dir = asc ? 'asc' : 'desc';
        const orderBy = sortKey === 'created'
            ? [{ createdAt: dir }]
            : sortKey === 'title' || sortKey === 'name'
                ? [{ title: dir }]
                : sortKey === 'due'
                    ? [{ dueAt: { sort: dir, nulls: 'last' } }]
                    : sortKey === 'published'
                        ? [{ publishedAt: { sort: dir, nulls: 'last' } }]
                        : sortKey === 'default'
                            ? [{ createdAt: 'desc' }]
                            : [{ updatedAt: dir }];
        const [total, doneRows] = await Promise.all([
            prisma_1.prisma.article.count({ where: where }),
            type === 'todo'
                ? prisma_1.prisma.article.groupBy({
                    by: ['done'],
                    where: where,
                    _count: { _all: true },
                })
                : Promise.resolve([]),
        ]);
        let doneCount = 0;
        let undoneCount = 0;
        for (const g of doneRows) {
            const n = Number(g?._count?._all || 0);
            if (g.done)
                doneCount += n;
            else
                undoneCount += n;
        }
        let rows;
        if (type === 'todo' && sortKey === 'default' && status !== 'deleted') {
            rows = await this.listTodoDefault(where, page, pageSize, undoneCount, doneCount);
        }
        else if (type === 'todo' && sortKey === 'progress' && status !== 'deleted') {
            rows = await this.listTodoByProgress(where, page, pageSize, asc);
        }
        else {
            rows = (await prisma_1.prisma.article.findMany({
                where: where,
                orderBy,
                skip: (page - 1) * pageSize,
                take: pageSize,
                select: this.LIST_SELECT,
            }));
        }
        const ids = rows.map((r) => String(r.id));
        const [tagLinks, folders, covers] = await Promise.all([
            ids.length
                ? prisma_1.prisma.articleTag.findMany({
                    where: { articleId: { in: ids } },
                    include: { tag: { select: { id: true, name: true } } },
                })
                : Promise.resolve([]),
            prisma_1.prisma.articleFolder.findMany({ where: { author: viewer, instanceId, type }, select: { id: true, name: true } }),
            (() => {
                const coverIds = rows.map((r) => String(r.coverFileId || '')).filter(Boolean);
                return coverIds.length
                    ? prisma_1.prisma.fileRecord.findMany({ where: { id: { in: coverIds } }, select: { id: true, name: true } })
                    : Promise.resolve([]);
            })(),
        ]);
        const tagMap = new Map();
        for (const link of tagLinks) {
            const key = String(link.articleId);
            const arr = tagMap.get(key);
            if (arr)
                arr.push(String(link.tag?.name || ''));
            else
                tagMap.set(key, [String(link.tag?.name || '')]);
        }
        const folderMap = new Map(folders.map((f) => [String(f.id), String(f.name || '')]));
        const coverMap = new Map(covers.map((f) => [String(f.id), String(f.name || '')]));
        const list = rows.map((r) => {
            const id = String(r.id);
            const excerpt = String(r.excerpt || '').trim() ||
                (String(r.type || type) === 'todo' ? (0, article_util_1.todoNamesOfArticle)(r.content, 140) : '') ||
                (0, article_util_1.excerptOfArticle)(r.content, 140);
            const excerptTasks = !String(r.excerpt || '').trim() && String(r.type || type) === 'todo'
                ? (0, article_util_1.todoNameItemsOfArticle)(r.content)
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
                dueAt: timeOf(r.dueAt),
                completedAt: timeOf(r.completedAt),
                repeatEvery: asInt(r.repeatEvery),
                repeatUnit: String(r.repeatUnit || ''),
                createdAt: timeOf(r.createdAt),
                updatedAt: timeOf(r.updatedAt),
                publishedAt: timeOf(r.publishedAt),
            };
        });
        return { type, list, total, doneCount, undoneCount, page, pageSize, hasMore: page * pageSize < total };
    }
    async listTodoDefault(where, page, pageSize, undoneTotal, doneTotal) {
        const skip = (page - 1) * pageSize;
        const undoneWhere = { ...where, done: false };
        const doneWhere = { ...where, done: true };
        const rowsByIds = async (ids) => {
            if (!ids.length)
                return [];
            const rows = (await prisma_1.prisma.article.findMany({
                where: { id: { in: ids } },
                select: this.LIST_SELECT,
            }));
            const map = new Map(rows.map((r) => [String(r.id), r]));
            return ids.map((id) => map.get(id)).filter(Boolean);
        };
        const doneIds = async (s, t) => {
            const rows = await prisma_1.prisma.article.findMany({
                where: doneWhere,
                orderBy: [{ createdAt: 'asc' }],
                skip: s,
                take: t,
                select: { id: true },
            });
            return rows.map((r) => String(r.id));
        };
        const undoneIds = async (s, t) => {
            const rows = await prisma_1.prisma.article.findMany({
                where: undoneWhere,
                select: { id: true, dueAt: true, publishedAt: true, createdAt: true },
            });
            const base = (r) => (r.publishedAt || r.createdAt).getTime();
            const left = (r) => r.dueAt ? r.dueAt.getTime() - base(r) : Number.POSITIVE_INFINITY;
            rows.sort((a, b) => {
                const d = left(a) - left(b);
                if (!Number.isNaN(d) && d !== 0)
                    return d;
                return b.createdAt.getTime() - a.createdAt.getTime();
            });
            return rows.slice(s, s + t).map((r) => String(r.id));
        };
        if (skip + pageSize <= undoneTotal) {
            return rowsByIds(await undoneIds(skip, pageSize));
        }
        if (skip >= undoneTotal) {
            return rowsByIds(await doneIds(skip - undoneTotal, pageSize));
        }
        const tail = await rowsByIds(await undoneIds(skip, undoneTotal - skip));
        const rest = pageSize - tail.length;
        if (rest > 0 && doneTotal > 0) {
            tail.push(...(await rowsByIds(await doneIds(0, rest))));
        }
        return tail;
    }
    async listTodoByProgress(where, page, pageSize, asc) {
        const rows = (await prisma_1.prisma.article.findMany({
            where: where,
            select: { id: true, todoTotal: true, todoDone: true, createdAt: true },
        }));
        const rate = (r) => Number(r.todoTotal) > 0 ? Number(r.todoDone) / Number(r.todoTotal) : 0;
        rows.sort((a, b) => {
            const d = rate(a) - rate(b);
            if (d !== 0)
                return asc ? d : -d;
            return b.createdAt.getTime() - a.createdAt.getTime();
        });
        const ids = rows.slice((page - 1) * pageSize, page * pageSize).map((r) => String(r.id));
        if (!ids.length)
            return [];
        const full = (await prisma_1.prisma.article.findMany({
            where: { id: { in: ids } },
            select: this.LIST_SELECT,
        }));
        const map = new Map(full.map((r) => [String(r.id), r]));
        return ids.map((id) => map.get(id)).filter(Boolean);
    }
    async ensureRepeats(viewer, instanceId) {
        const run = this.repeatLock.then(() => this.ensureRepeatsInner(viewer, instanceId), () => this.ensureRepeatsInner(viewer, instanceId));
        this.repeatLock = run.then(() => undefined, () => undefined);
        await run;
    }
    async ensureRepeatsInner(viewer, instanceId) {
        try {
            const now = new Date();
            const due = (await prisma_1.prisma.article.findMany({
                where: {
                    author: viewer,
                    instanceId,
                    type: 'todo',
                    status: { not: 'deleted' },
                    repeatNextAt: { not: null, lte: now },
                },
                orderBy: { repeatNextAt: 'asc' },
                take: 20,
            }));
            if (!due.length)
                return;
            let budget = MAX_REPEAT_PER_CALL;
            for (const src of due) {
                if (budget <= 0)
                    break;
                budget -= await this.materializeRepeats(src, now, budget);
            }
        }
        catch (e) {
            app_log_1.appLog.warn('article', `重复待办补生成失败：${e.message}`);
        }
    }
    async materializeRepeats(src, now, budget) {
        const every = asInt(src.repeatEvery);
        const unit = normalizeRepeatUnit(src.repeatUnit);
        if (!every || !unit) {
            await prisma_1.prisma.article.update({ where: { id: src.id }, data: { repeatNextAt: null } });
            return 0;
        }
        const seriesId = String(src.repeatSeriesId || src.id);
        if (!src.repeatSeriesId) {
            await prisma_1.prisma.article.update({ where: { id: src.id }, data: { repeatSeriesId: seriesId } });
        }
        const source = (await prisma_1.prisma.article.findUnique({
            where: { id: src.id },
            include: { tabs: { orderBy: [{ sort: 'asc' }] }, tags: { include: { tag: true } } },
        }));
        if (!source)
            return 0;
        let made = 0;
        let tailId = '';
        let pointer = new Date(String(src.repeatNextAt));
        while (pointer.getTime() <= now.getTime() && made < MAX_REPEAT_PER_SOURCE && made < budget) {
            const occDue = pointer;
            const nextPointer = addRepeatInterval(occDue, every, unit);
            const dup = await prisma_1.prisma.article.findFirst({
                where: { repeatSeriesId: seriesId, dueAt: occDue, status: { not: 'deleted' } },
                select: { id: true },
            });
            if (dup) {
                pointer = nextPointer;
                continue;
            }
            const occ = await prisma_1.prisma.article.create({
                data: {
                    type: 'todo',
                    title: source.title,
                    excerpt: source.excerpt,
                    note: source.note,
                    content: source.content,
                    folderId: source.folderId,
                    status: 'published',
                    done: false,
                    completedAt: null,
                    author: source.author,
                    instanceId: source.instanceId,
                    wordCount: source.wordCount,
                    todoTotal: source.todoTotal,
                    todoDone: source.todoDone,
                    mood: source.mood || '',
                    moodName: source.moodName || '',
                    weather: source.weather || '',
                    weatherName: source.weatherName || '',
                    locationId: source.locationId || '',
                    dueAt: occDue,
                    publishedAt: occDue,
                    repeatEvery: every,
                    repeatUnit: unit,
                    repeatNextAt: null,
                    repeatSeriesId: seriesId,
                    tabs: {
                        create: (source.tabs || []).map((t, i) => ({
                            title: String(t.title || (i === 0 ? '正文' : `页签${i + 1}`)),
                            content: String(t.content || ''),
                            sort: asInt(t.sort, i * 10),
                            todoTotal: asInt(t.todoTotal),
                            todoDone: asInt(t.todoDone),
                            wordCount: asInt(t.wordCount),
                        })),
                    },
                },
            });
            if (source.tags?.length) {
                for (const link of source.tags) {
                    const name = String(link?.tag?.name || '');
                    if (!name)
                        continue;
                    try {
                        const tag = await (0, tags_1.findOrCreateTag)(name, source.instanceId, 'todo');
                        if (tag)
                            await prisma_1.prisma.articleTag.create({ data: { articleId: occ.id, tagId: tag.id } });
                    }
                    catch (e) {
                    }
                }
            }
            made += 1;
            tailId = occ.id;
            pointer = nextPointer;
        }
        if (made && tailId) {
            await prisma_1.prisma.article.update({ where: { id: tailId }, data: { repeatNextAt: pointer } });
            await prisma_1.prisma.article.update({ where: { id: src.id }, data: { repeatNextAt: null } });
        }
        else {
            await prisma_1.prisma.article.update({ where: { id: src.id }, data: { repeatNextAt: pointer } });
        }
        if (made) {
            app_log_1.appLog.info('article', `重复待办补生成 ${made} 条（序列 ${seriesId}，每 ${every}${unit}）`, `${source.author}@${source.instanceId || 'default'}`);
        }
        return made;
    }
    async getArticle(viewer, instanceId, id) {
        await this.ensureRepeats(viewer, instanceId);
        const row = await prisma_1.prisma.article.findFirst({
            where: { id, author: viewer, instanceId },
            include: {
                tabs: { orderBy: [{ sort: 'asc' }, { createdAt: 'asc' }] },
                tags: { include: { tag: { select: { id: true, name: true } } } },
                markers: { include: { marker: { select: { id: true, name: true } } } },
            },
        });
        if (!row)
            return { error: '文章不存在' };
        let folderName = '';
        if (row.folderId) {
            const f = await prisma_1.prisma.articleFolder.findFirst({ where: { id: row.folderId }, select: { name: true } });
            folderName = String(f?.name || '');
        }
        let coverName = '';
        if (row.coverFileId) {
            const f = await prisma_1.prisma.fileRecord.findFirst({ where: { id: row.coverFileId }, select: { name: true } });
            coverName = String(f?.name || '');
        }
        const tabs = row.tabs.length
            ? row.tabs
            :
                [{ id: '', title: '正文', content: String(row.content || ''), sort: 0, todoTotal: 0, todoDone: 0, wordCount: 0 }];
        await (0, locations_1.attachLocationNames)([row]);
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
                mood: String(row.mood || ''),
                moodName: String(row.moodName || ''),
                weather: String(row.weather || ''),
                weatherName: String(row.weatherName || ''),
                markerName: String(row.markers?.[0]?.marker?.name || ''),
                location: String(row.placeName || ''),
                dueAt: timeOf(row.dueAt),
                repeatEvery: asInt(row.repeatEvery),
                repeatUnit: String(row.repeatUnit || ''),
                repeatNextAt: timeOf(row.repeatNextAt),
                repeatSeriesId: String(row.repeatSeriesId || ''),
                createdAt: timeOf(row.createdAt),
                updatedAt: timeOf(row.updatedAt),
                publishedAt: timeOf(row.publishedAt),
                metas: (0, notes_util_1.safeParse)(row.metas, {}),
                tags: row.tags.map((t) => String(t.tag?.name || '')).filter(Boolean),
                tabs: tabs.map((t) => ({
                    id: String(t.id || ''),
                    title: String(t.title || ''),
                    content: String(t.content || ''),
                    sort: asInt(t.sort),
                    todoTotal: asInt(t.todoTotal),
                    todoDone: asInt(t.todoDone),
                    wordCount: asInt(t.wordCount),
                })),
            },
        };
    }
    async createArticle(viewer, instanceId, input) {
        const type = (0, article_util_1.normalizeArticleType)(input.type);
        const title = String(input.title ?? '').trim().slice(0, article_util_1.MAX_ARTICLE_TITLE);
        const folderId = String(input.folderId ?? '');
        if (folderId) {
            const f = await prisma_1.prisma.articleFolder.findFirst({ where: { id: folderId, author: viewer, instanceId, type } });
            if (!f)
                return { error: '分类不存在' };
        }
        const content = String(input.content ?? '');
        const stat = (0, article_util_1.countTodoTasks)(content);
        const asked = String(input.status ?? '').trim();
        const status = type === 'todo' ? 'published' : asked === 'published' ? 'published' : 'draft';
        const article = await prisma_1.prisma.article.create({
            data: {
                type,
                title,
                content,
                folderId,
                author: viewer,
                instanceId,
                status,
                publishedAt: status === 'published' ? new Date() : null,
                wordCount: (0, article_util_1.countArticleWords)(content),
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
                            wordCount: (0, article_util_1.countArticleWords)(content),
                        },
                    ],
                },
            },
            include: { tabs: { orderBy: [{ sort: 'asc' }] } },
        });
        app_log_1.appLog.info('article', `新建${type === 'todo' ? '待办' : type === 'nav' ? '导航' : '文章'} ${article.id}（${viewer}@${instanceId || 'default'}）`);
        return { id: String(article.id), type, tabs: article.tabs.map((t) => ({ id: String(t.id), title: String(t.title || ''), content: String(t.content || ''), sort: asInt(t.sort) })) };
    }
    async updateArticle(viewer, instanceId, id, input) {
        const row = await prisma_1.prisma.article.findFirst({ where: { id, author: viewer, instanceId } });
        if (!row)
            return { error: '文章不存在' };
        const expect = input.version === undefined || input.version === null ? null : asInt(input.version, -1);
        if (expect !== null && expect !== asInt(row.version, 1)) {
            app_log_1.appLog.warn('article', `保存冲突：文章 ${id} 期望版本 ${expect}，库内 ${row.version}`);
            return { conflict: true, version: asInt(row.version, 1), error: '内容已在别处更新' };
        }
        const data = {};
        if (input.title !== undefined)
            data.title = String(input.title ?? '').trim().slice(0, article_util_1.MAX_ARTICLE_TITLE);
        if (input.excerpt !== undefined)
            data.excerpt = String(input.excerpt ?? '').slice(0, article_util_1.MAX_ARTICLE_EXCERPT);
        if (input.note !== undefined)
            data.note = String(input.note ?? '').slice(0, article_util_1.MAX_ARTICLE_NOTE);
        if (input.coverFileId !== undefined)
            data.coverFileId = String(input.coverFileId ?? '');
        if (input.folderId !== undefined) {
            const fid = String(input.folderId ?? '');
            if (fid) {
                const f = await prisma_1.prisma.articleFolder.findFirst({ where: { id: fid, author: viewer, instanceId, type: row.type } });
                if (!f)
                    return { error: '分类不存在' };
            }
            data.folderId = fid;
        }
        if (input.done !== undefined) {
            const nextDone = !!input.done;
            data.done = nextDone;
            if (nextDone !== !!row.done)
                data.completedAt = nextDone ? new Date() : null;
        }
        if (input.mood !== undefined)
            data.mood = String(input.mood ?? '').slice(0, 40);
        if (input.moodName !== undefined)
            data.moodName = String(input.moodName ?? '').slice(0, 60);
        if (input.weather !== undefined)
            data.weather = String(input.weather ?? '').slice(0, 40);
        if (input.weatherName !== undefined)
            data.weatherName = String(input.weatherName ?? '').slice(0, 60);
        if (input.location !== undefined) {
            const name = String(input.location ?? '').trim().slice(0, 80);
            const locType = String(row.type) === 'todo' ? locations_1.LOCATION_TYPE.todo : locations_1.LOCATION_TYPE.article;
            const loc = name ? await (0, locations_1.findOrCreateLocation)(name, instanceId, viewer, locType) : null;
            data.locationId = loc ? loc.id : '';
        }
        if (input.dueAt !== undefined) {
            const ts = Number(input.dueAt);
            data.dueAt = Number.isFinite(ts) && ts > 0 ? new Date(ts) : null;
        }
        if (input.status !== undefined) {
            const status = (0, article_util_1.normalizeArticleStatus)(input.status);
            data.status = status;
            if (status === 'published' && !row.publishedAt)
                data.publishedAt = new Date();
        }
        let repeatOff = false;
        if (input.repeatEvery !== undefined || input.repeatUnit !== undefined) {
            const everyRaw = input.repeatEvery === undefined ? asInt(row.repeatEvery) : asInt(input.repeatEvery);
            const unitRaw = input.repeatUnit === undefined ? String(row.repeatUnit || '') : input.repeatUnit;
            const every = Math.min(999, Math.max(0, everyRaw));
            const unit = normalizeRepeatUnit(unitRaw);
            if (!every || !unit) {
                data.repeatEvery = null;
                data.repeatUnit = null;
                data.repeatNextAt = null;
                repeatOff = true;
            }
            else {
                const anchor = (data.dueAt instanceof Date ? data.dueAt : row.dueAt) || row.publishedAt || row.createdAt;
                data.repeatEvery = every;
                data.repeatUnit = unit;
                if (!row.repeatSeriesId)
                    data.repeatSeriesId = String(row.id);
                const seriesId = String(row.repeatSeriesId || row.id);
                const otherTail = await prisma_1.prisma.article.findFirst({
                    where: {
                        repeatSeriesId: seriesId,
                        repeatNextAt: { not: null },
                        id: { not: row.id },
                        status: { not: 'deleted' },
                    },
                    select: { id: true },
                });
                if (!otherTail)
                    data.repeatNextAt = nextRepeatFrom(anchor, every, unit, new Date());
            }
        }
        else if (input.dueAt !== undefined && asInt(row.repeatEvery) > 0 && row.repeatNextAt) {
            const unit = normalizeRepeatUnit(row.repeatUnit);
            if (unit) {
                const anchor = (data.dueAt instanceof Date ? data.dueAt : null) || row.publishedAt || row.createdAt;
                data.repeatNextAt = nextRepeatFrom(anchor, asInt(row.repeatEvery), unit, new Date());
            }
        }
        data.version = asInt(row.version, 1) + 1;
        const updated = await prisma_1.prisma.article.update({ where: { id }, data: data });
        if (repeatOff) {
            const seriesId = String(row.repeatSeriesId || row.id);
            await prisma_1.prisma.article
                .updateMany({ where: { repeatSeriesId: seriesId, status: { not: 'deleted' } }, data: { repeatNextAt: null } })
                .catch(() => undefined);
        }
        if (input.markerName !== undefined) {
            try {
                const name = String(input.markerName ?? '').trim().slice(0, 120);
                const markerType = String(row.type || 'article');
                const marker = name ? await (0, markers_1.findOrCreateMarker)(name, instanceId, viewer, markerType) : null;
                await prisma_1.prisma.articleMarker.deleteMany({ where: { articleId: id } });
                if (marker)
                    await prisma_1.prisma.articleMarker.create({ data: { articleId: id, markerId: marker.id } });
            }
            catch (e) {
                app_log_1.appLog.warn('article', `保存标记失败：文章 ${id}`);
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
    async saveTabs(viewer, instanceId, id, input) {
        const row = await prisma_1.prisma.article.findFirst({ where: { id, author: viewer, instanceId } });
        if (!row)
            return { error: '文章不存在' };
        const expect = input.version === undefined || input.version === null ? null : asInt(input.version, -1);
        if (expect !== null && expect !== asInt(row.version, 1)) {
            app_log_1.appLog.warn('article', `页签保存冲突：文章 ${id} 期望版本 ${expect}，库内 ${row.version}`);
            return { conflict: true, version: asInt(row.version, 1), error: '内容已在别处更新' };
        }
        const raw = Array.isArray(input.tabs) ? input.tabs : [];
        if (!raw.length)
            return { error: '至少保留一个页签' };
        if (raw.length > article_util_1.MAX_ARTICLE_TABS)
            return { error: `页签最多 ${article_util_1.MAX_ARTICLE_TABS} 个` };
        const incoming = raw.slice(0, article_util_1.MAX_ARTICLE_TABS).map((t, i) => {
            const o = (t || {});
            const content = String(o.content ?? '');
            if (content.length > article_util_1.MAX_TAB_CONTENT)
                throw new Error('单个页签正文过长');
            const stat = (0, article_util_1.countTodoTasks)(content);
            return {
                id: String(o.id ?? ''),
                title: String(o.title ?? '').trim().slice(0, article_util_1.MAX_TAB_TITLE) || `页签 ${i + 1}`,
                content,
                sort: i * 10,
                todoTotal: stat.total,
                todoDone: stat.done,
                wordCount: (0, article_util_1.countArticleWords)(content),
            };
        });
        const existing = await prisma_1.prisma.articleTab.findMany({ where: { articleId: id }, select: { id: true } });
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
        await prisma_1.prisma.$transaction(async (tx) => {
            const removeIds = [...existingIds].filter((x) => !keepIds.has(x));
            if (removeIds.length)
                await tx.articleTab.deleteMany({ where: { id: { in: removeIds } } });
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
                }
                else {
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
            await tx.article.update({
                where: { id },
                data: {
                    content: incoming[0].content,
                    wordCount,
                    todoTotal,
                    todoDone,
                    version: asInt(row.version, 1) + 1,
                },
            });
        });
        const tabs = await prisma_1.prisma.articleTab.findMany({ where: { articleId: id }, orderBy: [{ sort: 'asc' }, { createdAt: 'asc' }] });
        const fresh = await prisma_1.prisma.article.findFirst({ where: { id }, select: { version: true, updatedAt: true, done: true, content: true } });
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
    async repeatHistory(viewer, instanceId, id) {
        const row = (await prisma_1.prisma.article.findFirst({
            where: { id, author: viewer, instanceId },
            select: {
                id: true,
                repeatSeriesId: true,
                repeatEvery: true,
                repeatUnit: true,
                repeatNextAt: true,
                createdAt: true,
            },
        }));
        if (!row)
            return { error: '文章不存在' };
        await this.ensureRepeats(viewer, instanceId);
        const seriesId = String(row.repeatSeriesId || row.id);
        const rows = (await prisma_1.prisma.article.findMany({
            where: { author: viewer, instanceId, type: 'todo', OR: [{ repeatSeriesId: seriesId }, { id: seriesId }] },
            orderBy: [{ createdAt: 'asc' }],
            select: {
                id: true,
                title: true,
                done: true,
                completedAt: true,
                dueAt: true,
                createdAt: true,
                repeatNextAt: true,
            },
        }));
        return {
            seriesId,
            repeatEvery: asInt(row.repeatEvery),
            repeatUnit: String(row.repeatUnit || ''),
            nextAt: timeOf(row.repeatNextAt),
            list: rows.map((r, i) => ({
                id: String(r.id),
                index: i + 1,
                title: String(r.title || ''),
                done: !!r.done,
                completedAt: timeOf(r.completedAt),
                dueAt: timeOf(r.dueAt),
                createdAt: timeOf(r.createdAt),
            })),
        };
    }
    parseHistoryTabs(raw) {
        try {
            const v = JSON.parse(String(raw || '[]'));
            return Array.isArray(v) ? v : [];
        }
        catch (e) {
            return [];
        }
    }
    normHistoryTabs(raw) {
        const arr = Array.isArray(raw) ? raw : [];
        return arr.slice(0, article_util_1.MAX_ARTICLE_TABS).map((t, i) => {
            const o = (t || {});
            return {
                title: String(o.title ?? '').trim().slice(0, article_util_1.MAX_TAB_TITLE) || `页签 ${i + 1}`,
                content: String(o.content ?? '').slice(0, article_util_1.MAX_TAB_CONTENT),
                sort: i * 10,
            };
        });
    }
    async pushHistory(viewer, instanceId, id, input = {}) {
        const row = await prisma_1.prisma.article.findFirst({
            where: { id, author: viewer, instanceId },
            select: {
                id: true,
                type: true,
                title: true,
                version: true,
                tabs: { orderBy: [{ sort: 'asc' }, { createdAt: 'asc' }], select: { title: true, content: true, sort: true } },
            },
        });
        if (!row)
            return { error: '内容不存在' };
        const tabs = this.normHistoryTabs(Array.isArray(input.tabs) ? input.tabs : row.tabs);
        if (!tabs.some((t) => String(t.content || '').trim()))
            return { ok: true, skipped: true };
        const tabsJson = JSON.stringify(tabs);
        const last = await prisma_1.prisma.articleHistory.findFirst({
            where: { articleId: id },
            orderBy: { createdAt: 'desc' },
            select: { tabs: true },
        });
        if (last && String(last.tabs || '') === tabsJson)
            return { ok: true, skipped: true };
        const preview = String(input.content ?? tabs[0]?.content ?? '');
        const created = await prisma_1.prisma.articleHistory.create({
            data: {
                articleId: id,
                title: String(input.title ?? row.title ?? '').slice(0, article_util_1.MAX_ARTICLE_TITLE),
                tabs: tabsJson,
                content: preview,
                charCount: (0, article_util_1.countArticleWords)(tabs.map((t) => t.content).join('\n')),
                version: asInt(input.version, asInt(row.version, 1)),
                author: viewer,
                instanceId,
            },
        });
        const overflow = await prisma_1.prisma.articleHistory.findMany({
            where: { articleId: id },
            orderBy: { createdAt: 'desc' },
            skip: MAX_HISTORY,
            select: { id: true },
        });
        if (overflow.length) {
            await prisma_1.prisma.articleHistory.deleteMany({ where: { id: { in: overflow.map((o) => o.id) } } });
        }
        return { id: created.id, createdAt: timeOf(created.createdAt) };
    }
    async listHistory(viewer, instanceId, id) {
        const row = await prisma_1.prisma.article.findFirst({ where: { id, author: viewer, instanceId }, select: { id: true } });
        if (!row)
            return { error: '内容不存在' };
        const rows = await prisma_1.prisma.articleHistory.findMany({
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
    async getHistory(viewer, instanceId, id, hid) {
        const row = await prisma_1.prisma.article.findFirst({ where: { id, author: viewer, instanceId }, select: { id: true } });
        if (!row)
            return { error: '内容不存在' };
        const h = await prisma_1.prisma.articleHistory.findFirst({ where: { id: hid, articleId: id } });
        if (!h)
            return { error: '历史记录不存在（可能已被更早的记录挤出保留范围）' };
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
    async restoreHistory(viewer, instanceId, id, hid) {
        const row = await prisma_1.prisma.article.findFirst({
            where: { id, author: viewer, instanceId },
            select: {
                id: true,
                title: true,
                version: true,
                type: true,
                tabs: { orderBy: [{ sort: 'asc' }, { createdAt: 'asc' }], select: { title: true, content: true, sort: true } },
            },
        });
        if (!row)
            return { error: '内容不存在' };
        const h = await prisma_1.prisma.articleHistory.findFirst({ where: { id: hid, articleId: id } });
        if (!h)
            return { error: '历史记录不存在' };
        const snap = this.normHistoryTabs(this.parseHistoryTabs(h.tabs));
        if (!snap.length)
            return { error: '这一版历史没有可恢复的正文' };
        await this.pushHistory(viewer, instanceId, id, {
            title: row.title,
            tabs: row.tabs,
            content: row.tabs[0]?.content || '',
        });
        const next = await prisma_1.prisma.$transaction(async (tx) => {
            await tx.articleTab.deleteMany({ where: { articleId: id } });
            let wordCount = 0;
            let todoTotal = 0;
            let todoDone = 0;
            for (let i = 0; i < snap.length; i += 1) {
                const t = snap[i];
                const stat = (0, article_util_1.countTodoTasks)(t.content);
                const wc = (0, article_util_1.countArticleWords)(t.content);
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
        app_log_1.appLog.info('article', `${row.type === 'todo' ? '待办' : '文章'} ${id} 恢复到历史 ${hid}`);
        return {
            version: asInt(next.version, 1),
            title: h.title || '',
            tabs: snap,
            done: !!next.done,
            updatedAt: timeOf(next.updatedAt),
        };
    }
    async tagCandidates(viewer, instanceId, typeRaw) {
        const type = (0, article_util_1.normalizeArticleType)(typeRaw);
        const scope = (0, tags_1.tagScope)(instanceId, type, viewer);
        const tags = await prisma_1.prisma.tag.findMany({
            where: { ...scope },
            orderBy: [{ createdAt: 'asc' }],
            select: { id: true, name: true },
        });
        const counts = await prisma_1.prisma.articleTag.groupBy({
            by: ['tagId'],
            where: { article: { author: viewer, instanceId, type } },
            _count: { _all: true },
        });
        const countMap = new Map(counts.map((c) => [String(c.tagId), Number(c._count?._all || 0)]));
        return tags
            .map((t) => ({ id: String(t.id), name: String(t.name || ''), count: countMap.get(String(t.id)) || 0 }))
            .filter((t) => t.name)
            .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
    }
    async setTags(viewer, instanceId, id, rawNames) {
        const row = await prisma_1.prisma.article.findFirst({ where: { id, author: viewer, instanceId } });
        if (!row)
            return { error: '文章不存在' };
        const names = (0, notes_util_1.normalizeTagNames)(rawNames).slice(0, notes_util_1.MAX_TAGS_PER_NOTE);
        const tagIds = [];
        for (const name of names) {
            const tag = await (0, tags_1.findOrCreateTag)(name, instanceId, viewer, String(row.type || 'article'));
            tagIds.push(String(tag.id));
        }
        await prisma_1.prisma.$transaction(async (tx) => {
            await tx.articleTag.deleteMany({ where: { articleId: id } });
            for (const tagId of tagIds) {
                await tx.articleTag.create({ data: { articleId: id, tagId } }).catch(() => undefined);
            }
        });
        return { tags: names };
    }
    async deleteArticle(viewer, instanceId, id) {
        const row = await prisma_1.prisma.article.findFirst({ where: { id, author: viewer, instanceId } });
        if (!row)
            return { error: '文章不存在' };
        await prisma_1.prisma.article.update({ where: { id }, data: { status: 'deleted', deletedAt: new Date() } });
        app_log_1.appLog.info('article', `${row.type === 'todo' ? '待办' : '文章'}进回收站：${id}（${row.title || '无标题'}）`);
        return { ok: true };
    }
    async restoreArticle(viewer, instanceId, id) {
        const row = await prisma_1.prisma.article.findFirst({ where: { id, author: viewer, instanceId } });
        if (!row)
            return { error: '文章不存在' };
        let folderId = String(row.folderId || '');
        if (folderId) {
            const f = await prisma_1.prisma.articleFolder.findFirst({ where: { id: folderId }, select: { id: true } });
            if (!f)
                folderId = '';
        }
        await prisma_1.prisma.article.update({
            where: { id },
            data: { status: 'draft', deletedAt: null, folderId },
        });
        return { ok: true };
    }
    async purgeArticle(viewer, instanceId, id) {
        const row = await prisma_1.prisma.article.findFirst({ where: { id, author: viewer, instanceId } });
        if (!row)
            return { error: '文章不存在' };
        await prisma_1.prisma.articleHistory.deleteMany({ where: { articleId: id } });
        await prisma_1.prisma.article.delete({ where: { id } });
        app_log_1.appLog.info('article', `彻底删除文章 ${id}（${row.title || '无标题'}）`);
        return { ok: true };
    }
};
exports.ArticleService = ArticleService;
exports.ArticleService = ArticleService = __decorate([
    (0, common_1.Injectable)()
], ArticleService);
