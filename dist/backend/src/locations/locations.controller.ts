import { Controller, Get, HttpException, HttpStatus, Query, Req } from '@nestjs/common';
import type { Request } from 'express';
import { currentSession } from '../auth/auth.guard';
import { pickLocationNames } from '../common/locations';

/**
 * 位置候选（v1.4.1.4，v1.4.1.5 加 type）
 * ---------------------------------------------------------------------------
 * GET /api/locations?instanceId=&q=&type=
 *   取当前账户 + 当前实例下 `locations` 字典里用过的位置名称（最近创建的在前）。
 *   q 为空 = 光标刚进输入框，给最近的一批；有值 = 按关键字模糊匹配。
 *   type 可选：moment / note / todo / article / register；不传 = 跨类型去重
 *   （默认口径，瞬间填过的地点在登记里也能直接选到）。
 *
 * 为什么单独开一个接口而不是塞进 /api/notes/locations：
 *   位置现在是全站共用的（瞬间 / 登记 / 记事 / 待办），挂在笔记下面名不正；
 *   /api/notes/locations 保留给旧前端，内部指向同一份字典。
 */
@Controller('api/locations')
export class LocationsController {
  @Get()
  async list(
    @Req() req: Request,
    @Query('instanceId') instanceId?: string,
    @Query('q') q?: string,
    @Query('type') type?: string,
  ) {
    const session = currentSession(req);
    const viewer = String(session?.user || '');
    if (!viewer) {
      throw new HttpException({ success: false, message: '请先登录后再使用位置' }, HttpStatus.UNAUTHORIZED);
    }
    const list = await pickLocationNames(instanceId || '', viewer, q || '', String(type || ''));
    return { success: true, list };
  }
}
