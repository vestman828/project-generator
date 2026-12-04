import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { ConfigService } from "@nestjs/config";

import session from "express-session";
import MongoStore from "connect-mongo";

import { AppModule } from "./app.module";

const ONE_MONTH_MS = 30 * 24 * 60 * 60 * 1000;
const ONE_MONTH_SECONDS = 30 * 24 * 60 * 60;

async function bootstrap() {
    // https://docs.nestjs.com/faq/raw-body
    // Memo 본문은 최대 14 MB이므로, 실제 큰 본문을 GraphQL JSON으로 받으려면
    // Express의 기본 body parser 제한을 올려야 함.
    // NestFactory.create(AppModule); 은 일반 Nest application 타입이고
    // Express용 Nest application 타입이 아님.
    // -> useBodyParser()를 타입상 사용할 수 없음
    const app = await NestFactory.create<NestExpressApplication>(AppModule);

    const configService = app.get(ConfigService);

    const mongoUrl = configService.getOrThrow<string>("MONGODB_URI");

    const sessionSecret = configService.getOrThrow<string>("SESSION_SECRET");

    const sessionCookieName =
        configService.get<string>("SESSION_COOKIE_NAME") ?? "generator.sid";

    const secureCookie =
        configService.get<string>("SESSION_COOKIE_SECURE") === "true";


    const trustProxy =
    configService.get<string>("TRUST_PROXY") === "true";
    
    if (trustProxy) {
        app.set("trust proxy", 1);
    }


    // Memo 본문 14 MB + GraphQL JSON 여유분
    app.useBodyParser("json", {
        limit: "30mb",
    });

    app.use(
        session({
            name: sessionCookieName,

            secret: sessionSecret,

            resave: false,

            saveUninitialized: false,

            store: MongoStore.create({
                mongoUrl,
                collectionName: "sessions",
                ttl: ONE_MONTH_SECONDS,
            }),

            cookie: {
                httpOnly: true,
                sameSite: "lax",
                secure: secureCookie,
                maxAge: ONE_MONTH_MS,
            },
        }),
    );

    app.enableCors({
        origin: configService.getOrThrow<string>("FRONTEND_ORIGIN"),
        credentials: true,
    });

    const port = Number(configService.get<string>("PORT") ?? "3000");
    const host = configService.get<string>("HOST") ?? "127.0.0.1";

    await app.listen(port, host);
}

bootstrap();
