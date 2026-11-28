"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.TAG_TYPE_REGISTER = exports.TAG_TYPE_MOMENT = exports.TAG_TYPE_NOTE = exports.TAG_TYPE_FILE = void 0;
exports.tagTypeOfKind = tagTypeOfKind;
exports.tagScope = tagScope;
exports.findOrCreateTag = findOrCreateTag;
exports.mergeDuplicateTags = mergeDuplicateTags;
exports.splitMomentTags = splitMomentTags;
exports.splitSharedNoteTags = splitSharedNoteTags;
exports.pickTagNames = pickTagNames;
const prisma_1 = require("./prisma");
exports.TAG_TYPE_FILE = 'file';
exports.TAG_TYPE_NOTE = 'note';
exports.TAG_TYPE_MOMENT = 'moment';
exports.TAG_TYPE_REGISTER = 'register';
function tagTypeOfKind(kind) {
    switch (String(kind || '')) {
        case 'moment':
            return exports.TAG_TYPE_MOMENT;
        case 'article':
            return 'article';
        case 'todo':
            return 'todo';
        case 'nav':
            return 'nav';
        case 'register':
            return exports.TAG_TYPE_REGISTER;
        case 'note':
        case 'memo':
            return exports.TAG_TYPE_NOTE;
        default:
            return exports.TAG_TYPE_NOTE;
    }
}
function tagScope(instanceId, type = exports.TAG_TYPE_FILE, owner = '') {
    const t = String(type || exports.TAG_TYPE_FILE);
    return {
        instanceId: String(instanceId || ''),
        type: t,
        scope: t === exports.TAG_TYPE_FILE ? '' : String(owner || ''),
    };
}
async function findOrCreateTag(name, instanceId, operator = '', type = exports.TAG_TYPE_FILE) {
    const n = String(name || '').trim();
    const scope = tagScope(instanceId, type, operator);
    const existed = await prisma_1.prisma.tag.findFirst({
        where: { ...scope, name: n },
        orderBy: { createdAt: 'asc' },
    });
    if (existed)
        return existed;
    try {
        const created = await prisma_1.prisma.tag.upsert({
            where: {
                name_instanceId_type_scope: {
                    name: n,
                    instanceId: scope.instanceId,
                    type: scope.type,
                    scope: scope.scope,
                },
            },
            update: {},
            create: {
                name: n,
                instanceId: scope.instanceId,
                type: scope.type,
                scope: scope.scope,
                owner: String(operator || ''),
            },
        });
        return created;
    }
    catch {
        const again = await prisma_1.prisma.tag.findFirst({ where: { ...scope, name: n }, orderBy: { createdAt: 'asc' } });
        if (again)
            return again;
        throw new Error(`标签创建失败：${n}`);
    }
}
async function mergeDuplicateTags() {
    let merged = 0;
    try {
        const rows = (await prisma_1.prisma.tag.findMany({ orderBy: { createdAt: 'asc' } }));
        const groups = new Map();
        for (const r of rows) {
            const key = `${String(r.instanceId || '')}\u0000${String(r.type || exports.TAG_TYPE_FILE)}\u0000${String(r.scope || '')}\u0000${r.name}`;
            const list = groups.get(key);
            if (list)
                list.push(r);
            else
                groups.set(key, [r]);
        }
        for (const list of groups.values()) {
            if (list.length < 2)
                continue;
            const [keep, ...dupes] = list;
            for (const dup of dupes) {
                const links = await prisma_1.prisma.fileTag.findMany({ where: { tagId: dup.id } });
                for (const link of links) {
                    const exists = await prisma_1.prisma.fileTag.findFirst({
                        where: { fileId: link.fileId, tagId: keep.id },
                        select: { id: true },
                    });
                    if (exists)
                        await prisma_1.prisma.fileTag.delete({ where: { id: link.id } });
                    else
                        await prisma_1.prisma.fileTag.update({ where: { id: link.id }, data: { tagId: keep.id } });
                }
                const noteLinks = await prisma_1.prisma.noteTag.findMany({ where: { tagId: dup.id } });
                for (const link of noteLinks) {
                    const exists = await prisma_1.prisma.noteTag.findUnique({
                        where: { noteId_tagId: { noteId: link.noteId, tagId: keep.id } },
                        select: { noteId: true },
                    });
                    if (exists)
                        await prisma_1.prisma.noteTag.delete({ where: { noteId_tagId: { noteId: link.noteId, tagId: dup.id } } });
                    else
                        await prisma_1.prisma.noteTag.update({ where: { noteId_tagId: { noteId: link.noteId, tagId: dup.id } }, data: { tagId: keep.id } });
                }
                await prisma_1.prisma.tag.delete({ where: { id: dup.id } }).catch(() => undefined);
                merged += 1;
            }
        }
    }
    catch {
    }
    return merged;
}
async function splitMomentTags() {
    let fixed = 0;
    try {
        const tags = await prisma_1.prisma.tag.findMany({ where: { type: exports.TAG_TYPE_NOTE } });
        for (const tag of tags) {
            const links = await prisma_1.prisma.noteTag.findMany({
                where: { tagId: tag.id },
                select: { noteId: true, note: { select: { kind: true, author: true } } },
            });
            if (!links.length)
                continue;
            const momentLinks = links.filter((l) => String(l.note?.kind || '') === 'moment');
            const memoLinks = links.filter((l) => String(l.note?.kind || '') !== 'moment');
            if (!momentLinks.length)
                continue;
            if (!memoLinks.length) {
                await prisma_1.prisma.tag.update({ where: { id: tag.id }, data: { type: exports.TAG_TYPE_MOMENT } }).catch(() => undefined);
                fixed += 1;
                continue;
            }
            const authors = Array.from(new Set(momentLinks.map((l) => String(l.note?.author || '')).filter(Boolean)));
            for (const author of authors) {
                const row = await findOrCreateTag(tag.name, String(tag.instanceId || ''), author, exports.TAG_TYPE_MOMENT);
                const mine = momentLinks.filter((l) => String(l.note?.author || '') === author);
                for (const link of mine) {
                    const exists = await prisma_1.prisma.noteTag.findUnique({
                        where: { noteId_tagId: { noteId: link.noteId, tagId: row.id } },
                        select: { noteId: true },
                    });
                    if (exists) {
                        await prisma_1.prisma.noteTag
                            .delete({ where: { noteId_tagId: { noteId: link.noteId, tagId: tag.id } } })
                            .catch(() => undefined);
                    }
                    else {
                        await prisma_1.prisma.noteTag
                            .update({ where: { noteId_tagId: { noteId: link.noteId, tagId: tag.id } }, data: { tagId: row.id } })
                            .catch(() => undefined);
                    }
                }
            }
            fixed += 1;
        }
    }
    catch (e) {
        console.warn(`[tag] 瞬间标签拆分失败：${e?.message || e}`);
    }
    return fixed;
}
async function splitSharedNoteTags() {
    let fixed = 0;
    try {
        const tags = await prisma_1.prisma.tag.findMany({ where: { type: exports.TAG_TYPE_NOTE } });
        for (const tag of tags) {
            const links = await prisma_1.prisma.noteTag.findMany({
                where: { tagId: tag.id },
                select: { noteId: true, note: { select: { author: true } } },
            });
            const authors = Array.from(new Set(links.map((l) => String(l.note?.author || '')).filter(Boolean))).sort();
            if (!authors.length) {
                const want = String(tag.owner || '');
                if (want && String(tag.scope || '') !== want) {
                    await prisma_1.prisma.tag.update({ where: { id: tag.id }, data: { scope: want } }).catch(() => undefined);
                    fixed += 1;
                }
                continue;
            }
            const owner = String(tag.owner || '');
            const keeper = authors.includes(owner) ? owner : authors[0];
            if (String(tag.scope || '') !== keeper) {
                await prisma_1.prisma.tag.update({ where: { id: tag.id }, data: { scope: keeper } }).catch(() => undefined);
                fixed += 1;
            }
            for (const author of authors) {
                if (author === keeper)
                    continue;
                const row = await findOrCreateTag(tag.name, String(tag.instanceId || ''), author, exports.TAG_TYPE_NOTE);
                const mine = links.filter((l) => String(l.note?.author || '') === author);
                for (const link of mine) {
                    const exists = await prisma_1.prisma.noteTag.findUnique({
                        where: { noteId_tagId: { noteId: link.noteId, tagId: row.id } },
                        select: { noteId: true },
                    });
                    if (exists) {
                        await prisma_1.prisma.noteTag
                            .delete({ where: { noteId_tagId: { noteId: link.noteId, tagId: tag.id } } })
                            .catch(() => undefined);
                    }
                    else {
                        await prisma_1.prisma.noteTag
                            .update({ where: { noteId_tagId: { noteId: link.noteId, tagId: tag.id } }, data: { tagId: row.id } })
                            .catch(() => undefined);
                    }
                }
                fixed += 1;
            }
        }
    }
    catch {
    }
    return fixed;
}
async function pickTagNames(instanceId, owner, keyword = '', type = '') {
    const me = String(owner || '');
    if (!me)
        return [];
    const kw = String(keyword || '').trim();
    const rows = await prisma_1.prisma.tag.findMany({
        where: {
            instanceId: String(instanceId || ''),
            scope: me,
            ...(type ? { type: String(type) } : { type: { not: exports.TAG_TYPE_FILE } }),
            ...(kw ? { name: { contains: kw, mode: 'insensitive' } } : {}),
        },
        orderBy: { createdAt: 'desc' },
        take: 120,
        select: { name: true },
    });
    const seen = new Set();
    const out = [];
    for (const r of rows) {
        const v = String(r.name || '').trim();
        if (!v || seen.has(v.toLowerCase()))
            continue;
        seen.add(v.toLowerCase());
        out.push(v);
        if (out.length >= 20)
            break;
    }
    return out;
}
