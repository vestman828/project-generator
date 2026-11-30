export interface AuthState {
    rgbVerified: boolean;
    isAdmin: boolean;
}

export interface VerifyRgbInput {
    r: number;
    g: number;
    b: number;
}
