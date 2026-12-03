import { Args, ID, Query, Resolver, Context, Mutation } from "@nestjs/graphql";

import { MemoService } from "./memo.service";
import { MemoType } from "./memo.type";
import { MemoSummaryType } from "./memo-summary.type";

import { AuthService } from "../auth/auth.service";
import type { Request } from "express";

import { UseGuards } from "@nestjs/common";

import { AdminGuard } from "../../common/guards/admin.guard";

import { CreateMemoInput } from "./dto/create-memo.input";
import { UpdateMemoInput } from "./dto/update-memo.input";

@Resolver(() => MemoType)
export class MemoResolver {
    constructor(
        private readonly memoService: MemoService,
        private readonly authService: AuthService,
    ) {}

    @Query(() => [MemoSummaryType], {
        name: "memos",
    })
    async getMemos(
        @Context("req")
        request: Request,
    ): Promise<MemoSummaryType[]> {
        if (this.authService.isAdmin(request)) {
            return this.memoService.findAll();
        }
        return this.memoService.findPublicAll();
    }

    @Query(() => MemoType, {
        name: "memo",
        nullable: true,
    })
    async getMemo(
        @Args("id", { type: () => ID })
        id: string,
        @Context("req")
        request: Request,
    ): Promise<MemoType | null> {
        if (this.authService.isAdmin(request)) {
            return this.memoService.findById(id);
        }
        return this.memoService.findPublicById(id);
    }

    @UseGuards(AdminGuard)
    @Mutation(() => MemoType)
    async createMemo(
        @Args("input")
        input: CreateMemoInput,
    ): Promise<MemoType> {
        return this.memoService.create(input);
    }

    @UseGuards(AdminGuard)
    @Mutation(() => MemoType)
    async updateMemo(
        @Args("id", {
            type: () => ID,
        })
        id: string,
        @Args("input")
        input: UpdateMemoInput,
    ): Promise<MemoType> {
        return this.memoService.update(id, input);
    }

    @UseGuards(AdminGuard)
    @Mutation(() => Boolean)
    async deleteMemo(
        @Args("id", { type: () => ID })
        id: string,
    ): Promise<boolean> {
        return this.memoService.delete(id);
    }
}
