import { Args, Context, Mutation, Query, Resolver } from "@nestjs/graphql";

import type { Request, Response } from "express";

import { AuthService } from "./auth.service";
import { VerifyRgbInput } from "./dto/verify-rgb.input";

import { AdminGuard } from "../../common/guards/admin.guard";
import { RgbVerifiedGuard } from "../../common/guards/rgb-verified.guard";
import { UseGuards } from "@nestjs/common";

@Resolver()
export class AuthResolver {
    constructor(private readonly authService: AuthService) {}

    @Query(() => Boolean)
    rgbVerified(
        @Context("req")
        request: Request,
    ): boolean {
        return this.authService.isRgbVerified(request);
    }

    @Query(() => Boolean)
    isAdmin(
        @Context("req")
        request: Request,
    ): boolean {
        return this.authService.isAdmin(request);
    }

    @Mutation(() => Boolean)
    verifyRgb(
        @Args("input")
        input: VerifyRgbInput,

        @Context("req")
        request: Request,
    ): Promise<boolean> {
        return this.authService.verifyRgb(request, input);
    }

    @UseGuards(RgbVerifiedGuard)
    @Mutation(() => Boolean)
    adminLogin(
        @Args("password")
        password: string,

        @Context("req")
        request: Request,
    ): Promise<boolean> {
        return this.authService.login(request, password);
    }

    @UseGuards(AdminGuard)
    @Mutation(() => Boolean)
    logout(
        @Context("req")
        request: Request,

        @Context("res")
        response: Response,
    ): Promise<boolean> {
        return this.authService.logout(request, response);
    }
}
