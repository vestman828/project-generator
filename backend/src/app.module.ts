import { Module } from "@nestjs/common";
import { ConfigModule, ConfigService } from "@nestjs/config";
import { MongooseModule } from "@nestjs/mongoose";
import { GraphQLModule } from "@nestjs/graphql";
import { ApolloDriver, ApolloDriverConfig } from "@nestjs/apollo";
import type { Request, Response } from "express";

import { AppResolver } from "./app.resolver";

import { AuthModule } from "./modules/auth/auth.module";

import { MemoModule } from "./modules/memo/memo.module";

import { FolderModule } from "./modules/folder/folder.module";

import { MediaModule } from "./modules/media/media.module";

import { BackupModule } from "./modules/backup/backup.module";

import mongoose from "mongoose";
mongoose.set("transactionAsyncLocalStorage", true);

@Module({
    imports: [
        ConfigModule.forRoot({
            isGlobal: true,
            expandVariables: true,
            envFilePath: "../.env",
        }),

        MongooseModule.forRootAsync({
            inject: [ConfigService],
            useFactory: (configService: ConfigService) => ({
                uri: configService.getOrThrow<string>("MONGODB_URI"),
            }),
        }),

        GraphQLModule.forRoot<ApolloDriverConfig>({
            driver: ApolloDriver,
            autoSchemaFile: true,
            sortSchema: true,

            introspection: false,

            maxRecursiveSelections: 32,

            parseOptions: {
                maxTokens: 1000,
            },

            allowBatchedHttpRequests: false,

            context: ({ req, res }: { req: Request; res: Response }) => ({
                req,
                res,
            }),
        }),
        MemoModule,
        AuthModule,
        FolderModule,
        MediaModule,
        BackupModule,
    ],
    providers: [AppResolver],
})
export class AppModule {}
