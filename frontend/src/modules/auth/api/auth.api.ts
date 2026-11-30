import { gql } from "graphql-request";

import { graphqlClient } from "@/app/graphql/client";
import type { AuthState, VerifyRgbInput } from "../auth.types";

export async function getAuthState(): Promise<AuthState> {
    return graphqlClient.request<AuthState>(gql`
        query GetAuthState {
            rgbVerified
            isAdmin
        }
    `);
}

export async function verifyRgb(input: VerifyRgbInput): Promise<boolean> {
    const result = await graphqlClient.request<{ verifyRgb: boolean }>(
        gql`
            mutation VerifyRgb($input: VerifyRgbInput!) {
                verifyRgb(input: $input)
            }
        `,
        { input },
    );

    return result.verifyRgb;
}

export async function adminLogin(password: string): Promise<boolean> {
    const result = await graphqlClient.request<{ adminLogin: boolean }>(
        gql`
            mutation AdminLogin($password: String!) {
                adminLogin(password: $password)
            }
        `,
        { password },
    );

    return result.adminLogin;
}

export async function logout(): Promise<boolean> {
    const result = await graphqlClient.request<{ logout: boolean }>(gql`
        mutation Logout {
            logout
        }
    `);

    return result.logout;
}
