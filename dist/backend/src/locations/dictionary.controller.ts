import { Controller, Get, HttpException, HttpStatus, Query, Req } from '@nestjs/common';
import type { Request } from 'express';
import { currentSession } from '../auth/auth.guard';
import { pickLocationNames } from '../common/locations';
import { pickMarkerNames } from '../common/markers';
import { pickTagNames } from '../common/tags';

/**
 * 全站字典候选（v1.4.1.14）—— 位置 / 标记 / 标签，三个输入框共用一套「两段式」口径。
 *
 * 为什么单开一组接口：
 *   这四个编辑器（发布瞬间 / 登记 / 记事 / 待办）过去各拿各的候选 ——
 *   聚焦时只给本模块的历史，输入后也未必能搜到别的模块填过的值。
 *   v1.4.1.14 需求统一成：
 *     · 光标刚进框（q 为空）→ 只给 `type` 这一类的历史（默认 register，即「登记分类」）；
 *     · 已经输入内容（q 非空）→ **忽略 type**，在整个实例内跨类型搜。
 *   口径收在后端一处，前端四个编辑器只传同一个 type，不会再各写一套。
 *
 * 路径：
 *   GET /api/dict/places?instanceId=&q=&type=
 *   GET /api/dict/markers?instanceId=&q=&type=
 *   GET /api/dict/tags?instanceId=&q=&type=
 * 返回统一为 { success: true, list: string[] }。
 *
 * 兼容：/api/locations（位置）与 /api/notes/markers（标记）保留不动，
 * 老调用方不受影响；新编辑器全部改走这里。
 */
@Controller('api/dict')
export class DictionaryController {
  /** 位置：与 /api/locations 同一份字典、同一套两段式规则 */
  @Get('places')
  async places(
    @Req() req: Request,
    @Query('instanceId') instanceId?: string,
    @Query('q') q?: string,
    @Query('type') type?: string,
  ) {
    const viewer = this.viewerOf(req);
    const rows = await pickLocationNames(instanceId || '', viewer, q || '', type || '');
    return { success: true, list: rows };
  }

  /** 标记（markers 表）：空关键字只给 type 这一类，输入后跨类型 */
  @Get('markers')
  async markers(
    @Req() req: Request,
    @Query('instanceId') instanceId?: string,
    @Query('q') q?: string,
    @Query('type') type?: string,
  ) {
    const viewer = this.viewerOf(req);
    const rows = await pickMarkerNames(instanceId || '', viewer, q || '', type || '');
    return { success: true, list: rows };
  }

  /** 标签（tags 表，不含文件标签）：空关键字只给 type 这一类，输入后跨内容类型 */
  @Get('tags')
  async tags(
    @Req() req: Request,
    @Query('instanceId') instanceId?: string,
    @Query('q') q?: string,
    @Query('type') type?: string,
  ) {
    const viewer = this.viewerOf(req);
    const rows = await pickTagNames(instanceId || '', viewer, q || '', type || '');
    return { success: true, list: rows };
  }

  private viewerOf(req: Request): string {
    const session = currentSession(req);
    const viewer = String(session?.user || '');
    if (!viewer) {
      throw new HttpException({ success: false, message: '请先登录后再使用候选' }, HttpStatus.UNAUTHORIZED);
    }
    return viewer;
  }
}
