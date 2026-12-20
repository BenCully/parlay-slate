import { createHmac } from 'node:crypto';
import {
  AssociateSoftwareTokenCommand,
  type AuthenticationResultType,
  ChangePasswordCommand,
  CognitoIdentityProviderClient,
  ConfirmForgotPasswordCommand,
  ConfirmSignUpCommand,
  ForgotPasswordCommand,
  GlobalSignOutCommand,
  InitiateAuthCommand,
  ResendConfirmationCodeCommand,
  RespondToAuthChallengeCommand,
  SetUserMFAPreferenceCommand,
  SignUpCommand,
  UpdateUserAttributesCommand,
  VerifySoftwareTokenCommand,
} from '@aws-sdk/client-cognito-identity-provider';

export interface CognitoTokens {
  accessToken: string;
  idToken: string;
  refreshToken?: string;
  expiresIn: number;
}

export type SignUpResult =
  | { kind: 'ok'; userId?: string }
  | { kind: 'exists' }
  | { kind: 'invalid_password'; message: string }
  | { kind: 'error' };

type ConfirmResult =
  | { kind: 'ok' }
  | { kind: 'already_confirmed' }
  | { kind: 'code_mismatch' }
  | { kind: 'expired_code' }
  | { kind: 'invalid_password'; message: string }
  | { kind: 'error' };

type AuthInitResult =
  | { kind: 'tokens'; tokens: CognitoTokens }
  | { kind: 'new_password_required'; challengeSession: string }
  | { kind: 'software_token_mfa'; challengeSession: string }
  | { kind: 'mfa_setup'; challengeSession: string }
  | { kind: 'invalid_credentials' }
  | { kind: 'password_reset_required' }
  | { kind: 'error' };

export type SimpleResult =
  { kind: 'ok' } | { kind: 'unauthorized' } | { kind: 'invalid_password'; message: string } | { kind: 'error' };

type AuthChallengeName = 'NEW_PASSWORD_REQUIRED' | 'SOFTWARE_TOKEN_MFA';

export interface CognitoAuthClient {
  signUp(email: string, password: string, displayName?: string | null): Promise<SignUpResult>;
  confirmSignUp(email: string, code: string): Promise<ConfirmResult>;
  resendConfirmationCode(email: string): Promise<{ kind: 'ok' } | { kind: 'error' }>;
  initiateAuth(email: string, password: string): Promise<AuthInitResult>;
  respondChallenge(
    email: string,
    challengeSession: string,
    challengeName: AuthChallengeName,
    responses: Record<string, string>,
  ): Promise<AuthInitResult>;
  forgotPassword(email: string): Promise<{ kind: 'ok' } | { kind: 'error' }>;
  confirmForgotPassword(email: string, code: string, newPassword: string): Promise<ConfirmResult>;
  changePassword(accessToken: string, currentPassword: string, newPassword: string): Promise<SimpleResult>;
  updateUserAttributes(accessToken: string, displayName: string | null): Promise<SimpleResult>;
  refreshTokens(
    refreshToken: string,
    username: string,
  ): Promise<{ kind: 'tokens'; tokens: CognitoTokens } | { kind: 'error' }>;
  associateSoftwareToken(
    accessToken: string,
  ): Promise<{ kind: 'ok'; secretCode: string } | { kind: 'unauthorized' } | { kind: 'error' }>;
  verifySoftwareToken(accessToken: string, code: string): Promise<SimpleResult>;
  setSoftwareTokenPreference(accessToken: string, enabled: boolean): Promise<SimpleResult>;
  globalSignOut(accessToken: string): Promise<void>;
}

/** Base64(HMAC-SHA256(clientSecret, username + clientId)). Username comes first. */
export function cognitoSecretHash(clientId: string, clientSecret: string, username: string): string {
  return createHmac('sha256', clientSecret)
    .update(username + clientId)
    .digest('base64');
}

function errorName(error: unknown): string {
  return error instanceof Error ? error.name : '';
}

function errorMessage(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  return 'Invalid password.';
}

function toTokens(result: AuthenticationResultType | undefined): CognitoTokens | null {
  if (!result || !result.AccessToken) return null;
  return {
    accessToken: result.AccessToken,
    idToken: result.IdToken ?? '',
    ...(result.RefreshToken ? { refreshToken: result.RefreshToken } : {}),
    expiresIn: result.ExpiresIn ?? 0,
  };
}

interface AuthResponseLike {
  ChallengeName?: string;
  Session?: string;
  AuthenticationResult?: AuthenticationResultType;
}

function handleAuthResponse(out: AuthResponseLike): AuthInitResult {
  const tokens = toTokens(out.AuthenticationResult);
  if (tokens) return { kind: 'tokens', tokens };

  if (out.ChallengeName === 'NEW_PASSWORD_REQUIRED') {
    return { kind: 'new_password_required', challengeSession: out.Session ?? '' };
  }
  if (out.ChallengeName === 'SOFTWARE_TOKEN_MFA') {
    return { kind: 'software_token_mfa', challengeSession: out.Session ?? '' };
  }
  if (out.ChallengeName === 'MFA_SETUP') {
    return { kind: 'mfa_setup', challengeSession: out.Session ?? '' };
  }
  return { kind: 'error' };
}

function mapAuthError(error: unknown): AuthInitResult {
  switch (errorName(error)) {
    case 'NotAuthorizedException':
    case 'UserNotConfirmedException':
    case 'CodeMismatchException':
      return { kind: 'invalid_credentials' };
    case 'PasswordResetRequiredException':
      return { kind: 'password_reset_required' };
    default:
      return { kind: 'error' };
  }
}

export function mapConfirmError(error: unknown, flow: 'signup' | 'reset'): ConfirmResult {
  switch (errorName(error)) {
    case 'CodeMismatchException':
      return { kind: 'code_mismatch' };
    case 'ExpiredCodeException':
      return { kind: 'expired_code' };
    case 'NotAuthorizedException':
      // ConfirmSignUp uses this for an account that is already confirmed.
      // ConfirmForgotPassword uses it for a disabled user or a bad client,
      // which is not an expired code.
      return flow === 'signup' ? { kind: 'already_confirmed' } : { kind: 'error' };
    case 'InvalidPasswordException':
      return { kind: 'invalid_password', message: errorMessage(error) };
    default:
      return { kind: 'error' };
  }
}

function mapSimpleError(error: unknown): SimpleResult {
  switch (errorName(error)) {
    case 'NotAuthorizedException':
      return { kind: 'unauthorized' };
    case 'InvalidPasswordException':
      return { kind: 'invalid_password', message: errorMessage(error) };
    default:
      return { kind: 'error' };
  }
}

export function createCognitoAuthClient(config: {
  clientId: string;
  clientSecret: string;
  region?: string;
}): CognitoAuthClient {
  const client = new CognitoIdentityProviderClient({
    ...(config.region ? { region: config.region } : {}),
    // Options for the default Node HTTP handler. throwOnRequestTimeout makes
    // a hung call fail instead of only logging, so one stuck request cannot
    // hold a Fastify worker.
    requestHandler: {
      connectionTimeout: 5_000,
      requestTimeout: 10_000,
      throwOnRequestTimeout: true,
    },
  });
  const { clientId, clientSecret } = config;
  const secretHash = (username: string): string => cognitoSecretHash(clientId, clientSecret, username);

  return {
    async signUp(email, password, displayName) {
      try {
        const out = await client.send(
          new SignUpCommand({
            ClientId: clientId,
            Username: email,
            Password: password,
            SecretHash: secretHash(email),
            UserAttributes: [
              { Name: 'email', Value: email },
              ...(displayName ? [{ Name: 'name', Value: displayName }] : []),
            ],
          }),
        );
        return { kind: 'ok', userId: out.UserSub ?? undefined };
      } catch (error) {
        switch (errorName(error)) {
          case 'UsernameExistsException':
            return { kind: 'exists' };
          case 'InvalidPasswordException':
            return { kind: 'invalid_password', message: errorMessage(error) };
          default:
            return { kind: 'error' };
        }
      }
    },

    async confirmSignUp(email, code) {
      try {
        await client.send(
          new ConfirmSignUpCommand({
            ClientId: clientId,
            Username: email,
            ConfirmationCode: code,
            SecretHash: secretHash(email),
          }),
        );
        return { kind: 'ok' };
      } catch (error) {
        return mapConfirmError(error, 'signup');
      }
    },

    async resendConfirmationCode(email) {
      try {
        await client.send(
          new ResendConfirmationCodeCommand({
            ClientId: clientId,
            Username: email,
            SecretHash: secretHash(email),
          }),
        );
        return { kind: 'ok' };
      } catch {
        return { kind: 'error' };
      }
    },

    async initiateAuth(email, password) {
      try {
        const out = await client.send(
          new InitiateAuthCommand({
            AuthFlow: 'USER_PASSWORD_AUTH',
            ClientId: clientId,
            AuthParameters: {
              USERNAME: email,
              PASSWORD: password,
              SECRET_HASH: secretHash(email),
            },
          }),
        );
        return handleAuthResponse(out);
      } catch (error) {
        return mapAuthError(error);
      }
    },

    async respondChallenge(email, challengeSession, challengeName, responses) {
      try {
        const out = await client.send(
          new RespondToAuthChallengeCommand({
            ClientId: clientId,
            ChallengeName: challengeName,
            Session: challengeSession,
            ChallengeResponses: {
              USERNAME: email,
              SECRET_HASH: secretHash(email),
              ...responses,
            },
          }),
        );
        return handleAuthResponse(out);
      } catch (error) {
        return mapAuthError(error);
      }
    },

    async forgotPassword(email) {
      try {
        await client.send(
          new ForgotPasswordCommand({
            ClientId: clientId,
            Username: email,
            SecretHash: secretHash(email),
          }),
        );
        return { kind: 'ok' };
      } catch {
        return { kind: 'error' };
      }
    },

    async confirmForgotPassword(email, code, newPassword) {
      try {
        await client.send(
          new ConfirmForgotPasswordCommand({
            ClientId: clientId,
            Username: email,
            ConfirmationCode: code,
            Password: newPassword,
            SecretHash: secretHash(email),
          }),
        );
        return { kind: 'ok' };
      } catch (error) {
        return mapConfirmError(error, 'reset');
      }
    },

    async changePassword(accessToken, currentPassword, newPassword) {
      try {
        await client.send(
          new ChangePasswordCommand({
            AccessToken: accessToken,
            PreviousPassword: currentPassword,
            ProposedPassword: newPassword,
          }),
        );
        return { kind: 'ok' };
      } catch (error) {
        return mapSimpleError(error);
      }
    },

    async updateUserAttributes(accessToken, displayName) {
      try {
        await client.send(
          new UpdateUserAttributesCommand({
            AccessToken: accessToken,
            UserAttributes: [{ Name: 'name', Value: displayName ?? '' }],
          }),
        );
        return { kind: 'ok' };
      } catch (error) {
        return mapSimpleError(error);
      }
    },

    async refreshTokens(refreshToken, username) {
      try {
        const out = await client.send(
          new InitiateAuthCommand({
            AuthFlow: 'REFRESH_TOKEN_AUTH',
            ClientId: clientId,
            AuthParameters: {
              REFRESH_TOKEN: refreshToken,
              // Cognito checks this against the user's internal username.
              // With email as an alias, that username is the sub, not the email.
              SECRET_HASH: secretHash(username),
            },
          }),
        );
        const tokens = toTokens(out.AuthenticationResult);
        if (!tokens) return { kind: 'error' };
        return { kind: 'tokens', tokens };
      } catch {
        return { kind: 'error' };
      }
    },

    async associateSoftwareToken(accessToken) {
      try {
        const out = await client.send(
          new AssociateSoftwareTokenCommand({
            AccessToken: accessToken,
          }),
        );
        if (!out.SecretCode) return { kind: 'error' };
        return { kind: 'ok', secretCode: out.SecretCode };
      } catch (error) {
        if (errorName(error) === 'NotAuthorizedException') return { kind: 'unauthorized' };
        return { kind: 'error' };
      }
    },

    async verifySoftwareToken(accessToken, code) {
      try {
        const out = await client.send(
          new VerifySoftwareTokenCommand({
            AccessToken: accessToken,
            UserCode: code,
          }),
        );
        if (out.Status === 'ERROR') return { kind: 'error' };
        return { kind: 'ok' };
      } catch (error) {
        return mapSimpleError(error);
      }
    },

    async setSoftwareTokenPreference(accessToken, enabled) {
      try {
        await client.send(
          new SetUserMFAPreferenceCommand({
            AccessToken: accessToken,
            SoftwareTokenMfaSettings: {
              Enabled: enabled,
              PreferredMfa: enabled,
            },
          }),
        );
        return { kind: 'ok' };
      } catch (error) {
        return mapSimpleError(error);
      }
    },

    async globalSignOut(accessToken) {
      try {
        await client.send(
          new GlobalSignOutCommand({
            AccessToken: accessToken,
          }),
        );
      } catch {
        // Best-effort: the local session is cleared by the caller regardless.
      }
    },
  };
}
