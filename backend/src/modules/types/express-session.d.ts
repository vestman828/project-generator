import "express-session";

declare module "express-session" {
    interface SessionData {
        rgbVerified?: boolean;
        rgbExpiresAt?: number;
        isAdmin?: boolean;
        adminExpiresAt?: number;
    }
}
