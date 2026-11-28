"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
var __param = (this && this.__param) || function (paramIndex, decorator) {
    return function (target, key) { decorator(target, key, paramIndex); }
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.DictionaryController = void 0;
const common_1 = require("@nestjs/common");
const auth_guard_1 = require("../auth/auth.guard");
const locations_1 = require("../common/locations");
const markers_1 = require("../common/markers");
const tags_1 = require("../common/tags");
let DictionaryController = class DictionaryController {
    async places(req, instanceId, q, type) {
        const viewer = this.viewerOf(req);
        const rows = await (0, locations_1.pickLocationNames)(instanceId || '', viewer, q || '', type || '');
        return { success: true, list: rows };
    }
    async markers(req, instanceId, q, type) {
        const viewer = this.viewerOf(req);
        const rows = await (0, markers_1.pickMarkerNames)(instanceId || '', viewer, q || '', type || '');
        return { success: true, list: rows };
    }
    async tags(req, instanceId, q, type) {
        const viewer = this.viewerOf(req);
        const rows = await (0, tags_1.pickTagNames)(instanceId || '', viewer, q || '', type || '');
        return { success: true, list: rows };
    }
    viewerOf(req) {
        const session = (0, auth_guard_1.currentSession)(req);
        const viewer = String(session?.user || '');
        if (!viewer) {
            throw new common_1.HttpException({ success: false, message: '请先登录后再使用候选' }, common_1.HttpStatus.UNAUTHORIZED);
        }
        return viewer;
    }
};
exports.DictionaryController = DictionaryController;
__decorate([
    (0, common_1.Get)('places'),
    __param(0, (0, common_1.Req)()),
    __param(1, (0, common_1.Query)('instanceId')),
    __param(2, (0, common_1.Query)('q')),
    __param(3, (0, common_1.Query)('type')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String, String, String]),
    __metadata("design:returntype", Promise)
], DictionaryController.prototype, "places", null);
__decorate([
    (0, common_1.Get)('markers'),
    __param(0, (0, common_1.Req)()),
    __param(1, (0, common_1.Query)('instanceId')),
    __param(2, (0, common_1.Query)('q')),
    __param(3, (0, common_1.Query)('type')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String, String, String]),
    __metadata("design:returntype", Promise)
], DictionaryController.prototype, "markers", null);
__decorate([
    (0, common_1.Get)('tags'),
    __param(0, (0, common_1.Req)()),
    __param(1, (0, common_1.Query)('instanceId')),
    __param(2, (0, common_1.Query)('q')),
    __param(3, (0, common_1.Query)('type')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String, String, String]),
    __metadata("design:returntype", Promise)
], DictionaryController.prototype, "tags", null);
exports.DictionaryController = DictionaryController = __decorate([
    (0, common_1.Controller)('api/dict')
], DictionaryController);
