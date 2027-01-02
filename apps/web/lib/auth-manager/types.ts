import type { User, CreateUserData } from '../database';

export interface AuthResult {
  success: boolean;
  user?: User;
  error?: string;
  cookieHeaders?: Headers;
  requiresEmailVerification?: boolean;
  agencySetup?: boolean;
}

export interface LoginCredentials {
  email: string;
  password: string;
}

export type RegisterData = CreateUserData & {
  agency?: { name: string; portfolioSize: number };
  termsVersion?: string;
  termsAccepted?: boolean;
};
