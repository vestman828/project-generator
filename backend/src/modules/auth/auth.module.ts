import { Module } from "@nestjs/common";

import { AdminGuard } from "../../common/guards/admin.guard";
import { RgbVerifiedGuard } from "../../common/guards/rgb-verified.guard";

import { AuthResolver } from "./auth.resolver";
import { AuthService } from "./auth.service";

@Module({
    providers: [AuthResolver, AuthService, RgbVerifiedGuard, AdminGuard],
    exports: [AuthService, RgbVerifiedGuard, AdminGuard],
})
export class AuthModule {}
