import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { createHash } from 'node:crypto';
import type { Request, Response } from 'express';
import { PrismaService } from '../../platform/prisma.service';
import type { AuthenticatedRequest } from './authenticated-request';
import {
  ALERTED_PHONE_LIFETIME_MS,
  extendedExpiry,
  SESSION_LIFETIME_MS,
  setSessionCookie,
} from './session-lifetime';

@Injectable()
export class SessionGuard implements CanActivate {
  public constructor(private readonly prisma: PrismaService) {}

  public async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<Request>();
    const authorization = request.header('authorization');
    const bearer = authorization?.match(/^Bearer\s+(.+)$/i)?.[1];
    const token = bearer ?? (request.cookies?.elise_session as string | undefined);
    if (!token) throw new UnauthorizedException('Authentication required');
    const tokenHash = createHash('sha256').update(token).digest('hex');
    const session = await this.prisma.session.findUnique({
      where: { tokenHash },
      include: {
        user: true,
        pushSubscriptions: { where: { enabled: true }, select: { id: true }, take: 1 },
      },
    });
    if (!session || session.expiresAt <= new Date())
      throw new UnauthorizedException('Session expired');
    const activeMembership = await this.prisma.membership.findFirst({
      where: { userId: session.userId, disabledAt: null },
      select: { id: true },
    });
    if (!activeMembership) throw new UnauthorizedException('Access disabled');
    const passwordChangeRoute = request.path.endsWith('/auth/change-password');
    const logoutRoute = request.path.endsWith('/auth/logout');
    const meRoute = request.path.endsWith('/auth/me');
    if (session.user.mustChangePassword && !passwordChangeRoute && !logoutRoute && !meRoute) {
      throw new ForbiddenException('Password change required');
    }
    (request as AuthenticatedRequest).userId = session.userId;
    (request as AuthenticatedRequest).sessionId = session.id;
    if (!logoutRoute) await this.extend(session, context, bearer ? null : token);
    return true;
  }

  /** People who use Élise stay signed in: at most once a day, the end of the session moves away. */
  private async extend(
    session: { id: string; expiresAt: Date; pushSubscriptions: unknown[] },
    context: ExecutionContext,
    cookieToken: string | null,
  ): Promise<void> {
    const expiresAt = extendedExpiry(
      session.expiresAt,
      session.pushSubscriptions.length ? ALERTED_PHONE_LIFETIME_MS : SESSION_LIFETIME_MS,
    );
    if (!expiresAt) return;
    // updateMany: the session may have been closed from another device in the meantime.
    await this.prisma.session.updateMany({ where: { id: session.id }, data: { expiresAt } });
    const http = context.switchToHttp();
    const response = http.getResponse<Response>();
    if (cookieToken && !response.headersSent)
      setSessionCookie(http.getRequest<Request>(), response, cookieToken);
  }
}
