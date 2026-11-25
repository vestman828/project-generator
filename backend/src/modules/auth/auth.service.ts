import {
    BadRequestException,
    ForbiddenException,
    Injectable,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";

import { scrypt, timingSafeEqual } from "node:crypto";

import { promisify } from "node:util";

import type { Request, Response } from "express";

import { VerifyRgbInput } from "./dto/verify-rgb.input";

const scryptAsync = promisify(scrypt);

const AUTH_DURATION_MS = 30 * 24 * 60 * 60 * 1000;

@Injectable()
export class AuthService {
    constructor(private readonly configService: ConfigService) {}

    async verifyRgb(request: Request, input: VerifyRgbInput): Promise<boolean> {
        this.validateRgbInput(input);

        const expectedR = Number(
            this.configService.getOrThrow<string>("ADMIN_RGB_R"),
        );

        const expectedG = Number(
            this.configService.getOrThrow<string>("ADMIN_RGB_G"),
        );

        const expectedB = Number(
            this.configService.getOrThrow<string>("ADMIN_RGB_B"),
        );

        const matches =
            input.r === expectedR &&
            input.g === expectedG &&
            input.b === expectedB;

        if (!matches) {
            return false;
        }

        await this.regenerateSession(request);

        request.session.rgbVerified = true;
        request.session.rgbExpiresAt = Date.now() + AUTH_DURATION_MS;

        request.session.isAdmin = false;
        delete request.session.adminExpiresAt;

        await this.saveSession(request);

        return true;
    }

    async login(request: Request, password: string): Promise<boolean> {
        if (!this.isRgbVerified(request)) {
            throw new ForbiddenException("RGB authentication required");
        }

        const passwordMatches = await this.verifyPassword(password);

        if (!passwordMatches) {
            return false;
        }

        const rgbExpiresAt = request.session.rgbExpiresAt;

        await this.regenerateSession(request);

        request.session.rgbVerified = true;
        request.session.rgbExpiresAt = rgbExpiresAt;

        request.session.isAdmin = true;
        request.session.adminExpiresAt = Date.now() + AUTH_DURATION_MS;

        await this.saveSession(request);

        return true;
    }

    isRgbVerified(request: Request): boolean {
        const session = request.session;

        const valid =
            session.rgbVerified === true &&
            typeof session.rgbExpiresAt === "number" &&
            session.rgbExpiresAt > Date.now();

        if (!valid) {
            session.rgbVerified = false;
            delete session.rgbExpiresAt;
        }

        return valid;
    }

    isAdmin(request: Request): boolean {
        const session = request.session;

        const valid =
            session.isAdmin === true &&
            typeof session.adminExpiresAt === "number" &&
            session.adminExpiresAt > Date.now();

        if (!valid) {
            session.isAdmin = false;
            delete session.adminExpiresAt;
        }

        return valid;
    }

    async logout(request: Request, response: Response): Promise<boolean> {
        if (!this.isAdmin(request)) {
            throw new ForbiddenException(
                "Administrator authentication required",
            );
        }

        const cookieName =
            this.configService.get<string>("SESSION_COOKIE_NAME") ??
            "generator.sid";

        await new Promise<void>((resolve, reject) => {
            request.session.destroy((error) => {
                if (error) {
                    reject(error);
                    return;
                }

                resolve();
            });
        });

        response.clearCookie(cookieName, {
            path: "/",
        });

        return true;
    }

    private validateRgbInput(input: VerifyRgbInput): void {
        const values = [input.r, input.g, input.b];

        const valid = values.every(
            (value) => Number.isInteger(value) && value >= 0 && value <= 255,
        );

        if (!valid) {
            throw new BadRequestException(
                "RGB values must be integers from 0 to 255",
            );
        }
    }

    private async verifyPassword(password: string): Promise<boolean> {
        const stored = this.configService.getOrThrow<string>(
            "ADMIN_PASSWORD_HASH",
        );

        const parts = stored.split(":");

        if (parts.length !== 2) {
            throw new Error("Invalid ADMIN_PASSWORD_HASH format");
        }

        const [saltHex, hashHex] = parts;

        const salt = Buffer.from(saltHex, "hex");
        const expectedHash = Buffer.from(hashHex, "hex");

        if (salt.length === 0 || expectedHash.length === 0) {
            throw new Error("Invalid ADMIN_PASSWORD_HASH");
        }

        const actualHash = (await scryptAsync(
            password,
            salt,
            expectedHash.length,
        )) as Buffer;

        if (actualHash.length !== expectedHash.length) {
            return false;
        }

        return timingSafeEqual(actualHash, expectedHash);
    }

    private async regenerateSession(request: Request): Promise<void> {
        await new Promise<void>((resolve, reject) => {
            request.session.regenerate((error) => {
                if (error) {
                    reject(error);
                    return;
                }

                resolve();
            });
        });
    }

    private async saveSession(request: Request): Promise<void> {
        await new Promise<void>((resolve, reject) => {
            request.session.save((error) => {
                if (error) {
                    reject(error);
                    return;
                }

                resolve();
            });
        });
    }
}
