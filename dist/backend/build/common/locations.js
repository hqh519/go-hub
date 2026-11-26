"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.LOCATION_TYPE = void 0;
exports.locationScope = locationScope;
exports.findOrCreateLocation = findOrCreateLocation;
exports.findLocationIds = findLocationIds;
exports.findLocationId = findLocationId;
exports.locationNameMap = locationNameMap;
exports.attachLocationNames = attachLocationNames;
exports.pickLocationNames = pickLocationNames;
exports.locationIdsByKeyword = locationIdsByKeyword;
const prisma_1 = require("./prisma");
exports.LOCATION_TYPE = {
    moment: 'moment',
    note: 'note',
    todo: 'todo',
    article: 'article',
    register: 'register',
};
function locationScope(instanceId, owner) {
    return {
        instanceId: String(instanceId || ''),
        scope: String(owner || ''),
    };
}
async function findOrCreateLocation(name, instanceId, owner, type = '') {
    const n = String(name || '').trim().slice(0, 80);
    if (!n)
        return null;
    const scope = locationScope(instanceId, owner);
    const kind = String(type || '');
    const existed = await prisma_1.prisma.location.findFirst({ where: { ...scope, name: n, type: kind } });
    if (existed)
        return { id: existed.id, name: existed.name };
    try {
        const created = await prisma_1.prisma.location.upsert({
            where: { name_instanceId_scope_type: { name: n, ...scope, type: kind } },
            update: {},
            create: { name: n, ...scope, type: kind, owner: String(owner || '') },
        });
        return { id: created.id, name: created.name };
    }
    catch {
        const again = await prisma_1.prisma.location.findFirst({ where: { ...scope, name: n, type: kind } });
        return again ? { id: again.id, name: again.name } : null;
    }
}
async function findLocationIds(name, instanceId, owner, type = '') {
    const n = String(name || '').trim();
    if (!n)
        return [];
    const rows = await prisma_1.prisma.location.findMany({
        where: {
            ...locationScope(instanceId, owner),
            name: n,
            ...(type ? { type: String(type) } : {}),
        },
        select: { id: true },
    });
    return rows.map((r) => r.id);
}
async function findLocationId(name, instanceId, owner, type = '') {
    const ids = await findLocationIds(name, instanceId, owner, type);
    return ids.length ? ids[0] : '';
}
async function locationNameMap(ids) {
    const list = Array.from(new Set(ids.map((x) => String(x || '')).filter(Boolean)));
    if (!list.length)
        return new Map();
    const rows = await prisma_1.prisma.location.findMany({
        where: { id: { in: list } },
        select: { id: true, name: true },
    });
    return new Map(rows.map((r) => [r.id, String(r.name || '')]));
}
async function attachLocationNames(rows) {
    if (!rows.length)
        return rows;
    const map = await locationNameMap(rows.map((r) => String(r?.locationId || '')));
    if (!map.size)
        return rows;
    for (const r of rows)
        r.placeName = map.get(String(r?.locationId || '')) || '';
    return rows;
}
async function pickLocationNames(instanceId, owner, keyword = '', type = '') {
    const me = String(owner || '');
    if (!me)
        return [];
    const kw = String(keyword || '').trim();
    const rows = await prisma_1.prisma.location.findMany({
        where: {
            ...locationScope(instanceId, me),
            ...(kw
                ? { name: { contains: kw, mode: 'insensitive' } }
                : type
                    ? { type: String(type) }
                    : {}),
        },
        orderBy: { createdAt: 'desc' },
        take: 60,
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
async function locationIdsByKeyword(keyword, instanceId, owner) {
    const kw = String(keyword || '').trim();
    if (!kw)
        return [];
    const rows = await prisma_1.prisma.location.findMany({
        where: { ...locationScope(instanceId, owner), name: { contains: kw, mode: 'insensitive' } },
        select: { id: true },
        take: 200,
    });
    return rows.map((r) => r.id);
}
