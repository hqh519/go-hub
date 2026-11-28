import { Module } from '@nestjs/common';
import { AuthController } from './auth/auth.controller';
import { OptionalAuthGuard } from './auth/auth.guard';
import { ChannelsController, ChannelManageController, ChannelAllowedController, StorageSettingsController, ChannelsService } from './channels/channels.controller';
import { UploadController } from './upload/upload.controller';
import { UploadService } from './upload/upload.service';
import { LinkController, ManageController, UserConfigController } from './files/files.controller';
import { AvatarController, UsersController } from './users/users.controller';
import { TokenApiController } from './tokens/token-api.controller';
import { WebDavController } from './webdav/webdav.controller';
import { WebDavAdminController } from './webdav/webdav-admin.controller';
// v1.0.8：普通用户自助管理自己的 WebDAV 渠道（/api/webdav-self）
import { WebDavSelfController } from './webdav/webdav-self.controller';
import { SettingsService } from './settings/settings.service';
import { SysConfigService } from './settings/sysconfig.service';
import { StorageChannelService } from './storage/storage-channel.service';
import { PublicCompatController, ManageCompatController } from './compat/compat.controller';
// v2.3.0 新增：访问记录 + 发信邮箱
import { AccessController, AccessAdminController } from './access/access.controller';
import { AccessService } from './access/access.service';
import { MailController } from './mail/mail.controller';
import { MailService } from './mail/mail.service';
// v3.0.0 多实例：实例管理（创建 / 邀请 / 成员）
import { InstancesModule } from './instances/instances.module';
// v3.0.0 对外分享：目录 / 标签的公开浏览地址（/api/shares）
import { SharesModule } from './shares/shares.module';
// v3.0.0 本地文件系统：浏览 / 预览 / 批量上传到图床（/api/localfiles）
import { LocalFilesController } from './localfiles/localfiles.controller';
// v1.2.0 笔记板块（首发热身：瞬间）—— /api/notes
import { NotesController } from './notes/notes.controller';
// v1.3.5.3 登记功能 —— /api/reg
import { RegController } from './reg/reg.controller';
import { RegService } from './reg/reg.service';
import { NotesService } from './notes/notes.service';
// v1.3.0 笔记管理（memo）—— 目录树 + 文档型笔记，与瞬间共用 notes 主表
import { MemoController } from './notes/memo.controller';
import { MemoService } from './notes/memo.service';
// v1.4.0 文章板块（文章 / 待办 / 导航共用一张表）—— /api/article
import { ArticleController } from './article/article.controller';
import { ArticleService } from './article/article.service';
// v1.4.1.4：位置字典（全站共用，/api/locations）
import { LocationsController } from './locations/locations.controller';
// v1.4.1.14：位置 / 标记 / 标签的跨模块候选（/api/dict/*，两段式口径收在服务端）
import { DictionaryController } from './locations/dictionary.controller';

@Module({
  imports: [InstancesModule, SharesModule],
  controllers: [
    AuthController,
    ChannelsController,
    ChannelAllowedController,
    ChannelManageController,
    StorageSettingsController,
    UploadController,
    LinkController,
    ManageController,
    UserConfigController,
    UsersController,
    AvatarController,
    TokenApiController,
    WebDavController,
    WebDavAdminController,
    WebDavSelfController,
    PublicCompatController,
    ManageCompatController,
    AccessController,
    AccessAdminController,
    MailController,
    LocalFilesController,
    NotesController,
    RegController,
    // v1.3.0：笔记管理（/api/memo）
    MemoController,
    // v1.4.0：文章板块（/api/article）
    ArticleController,
    // v1.4.1.4：位置字典候选（/api/locations）
    LocationsController,
    // v1.4.1.14：位置 / 标记 / 标签的跨模块候选（/api/dict/*）
    DictionaryController,
  ],
  providers: [
    SettingsService,
    SysConfigService,
    ChannelsService,
    StorageChannelService,
    UploadService,
    OptionalAuthGuard,
    AccessService,
    MailService,
    NotesService,
    RegService,
    MemoService,
    ArticleService,
  ],
})
export class AppModule {}
