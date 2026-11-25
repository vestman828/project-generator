import { Query, Resolver } from "@nestjs/graphql";
import { InjectConnection } from "@nestjs/mongoose";
import { Connection } from "mongoose";

@Resolver()
export class AppResolver {
    constructor(
        @InjectConnection()
        private readonly connection: Connection,
    ) {}

    @Query(() => String)
    async health(): Promise<string> {
        if (!this.connection.db) {
            throw new Error("MongoDB connection is not available");
        }

        await this.connection.db.admin().ping();

        return "graphql: ok, mongodb: ok";
    }
}
