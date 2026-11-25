import {
    CanActivate,
    ExecutionContext,
    ForbiddenException,
    Injectable,
} from "@nestjs/common";
import { GqlExecutionContext } from "@nestjs/graphql";
import type { Request } from "express";

import { AuthService } from "../../modules/auth/auth.service";

@Injectable()
export class AdminGuard implements CanActivate {
    constructor(private readonly authService: AuthService) {}

    canActivate(context: ExecutionContext): boolean {
        const gqlContext = GqlExecutionContext.create(context);

        const request = gqlContext.getContext<{ req: Request }>().req;

        if (!this.authService.isAdmin(request)) {
            throw new ForbiddenException(
                "Administrator authentication required",
            );
        }

        return true;
    }
}
