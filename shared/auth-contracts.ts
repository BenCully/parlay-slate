import { type Static, Type } from '@sinclair/typebox';

const Email = Type.String({ minLength: 3, maxLength: 254 });
const Code = Type.String({ minLength: 1, maxLength: 32 });
const Password = Type.String({ minLength: 1, maxLength: 256 });

export const UserRoleSchema = Type.Union([Type.Literal('admin'), Type.Literal('user')]);

export const UserStatusSchema = Type.Union([Type.Literal('pending'), Type.Literal('active'), Type.Literal('disabled')]);

export const AuthMeSchema = Type.Object(
  {
    userId: Type.String(),
    email: Type.String(),
    displayName: Type.Union([Type.String(), Type.Null()]),
    role: UserRoleSchema,
    status: UserStatusSchema,
    mfaEnabled: Type.Boolean(),
    avatarRevision: Type.Union([Type.String({ minLength: 1, maxLength: 40 }), Type.Null()]),
  },
  { additionalProperties: false },
);

export const RegisterRequestSchema = Type.Object(
  {
    email: Email,
    password: Password,
    displayName: Type.Optional(Type.Union([Type.String({ maxLength: 80 }), Type.Null()])),
  },
  { additionalProperties: false },
);

export const ConfirmRequestSchema = Type.Object(
  {
    email: Email,
    code: Code,
  },
  { additionalProperties: false },
);

export const ResendRequestSchema = Type.Object(
  {
    email: Email,
  },
  { additionalProperties: false },
);

export const LoginRequestSchema = Type.Object(
  {
    email: Email,
    password: Type.Optional(Type.String()),
    newPassword: Type.Optional(Type.String()),
    totpCode: Type.Optional(Type.String()),
    challengeSession: Type.Optional(Type.String()),
    next: Type.Optional(Type.String({ maxLength: 1024 })),
  },
  { additionalProperties: false },
);

export const ForgotRequestSchema = Type.Object(
  {
    email: Email,
  },
  { additionalProperties: false },
);

export const ResetRequestSchema = Type.Object(
  {
    email: Email,
    code: Code,
    password: Password,
  },
  { additionalProperties: false },
);

export const MeUpdateSchema = Type.Object(
  {
    displayName: Type.String({ maxLength: 80 }),
  },
  { additionalProperties: false },
);

export const ChangePasswordSchema = Type.Object(
  {
    currentPassword: Password,
    newPassword: Password,
  },
  { additionalProperties: false },
);

export const MfaVerifySetupSchema = Type.Object(
  {
    code: Code,
  },
  { additionalProperties: false },
);

export const AuthOkSchema = Type.Object(
  {
    ok: Type.Literal(true),
  },
  { additionalProperties: false },
);

export const LoginSuccessSchema = Type.Object(
  {
    ok: Type.Literal(true),
    location: Type.String(),
  },
  { additionalProperties: false },
);

export const LoginChallengeSchema = Type.Object(
  {
    challenge: Type.Union([Type.Literal('new_password_required'), Type.Literal('software_token_mfa')]),
    challengeSession: Type.String(),
    email: Type.String(),
  },
  { additionalProperties: false },
);

export const MfaSetupSchema = Type.Object(
  {
    secretCode: Type.String(),
    otpauthUri: Type.String(),
    qrCodeDataUrl: Type.String(),
  },
  { additionalProperties: false },
);

export type UserRoleDto = Static<typeof UserRoleSchema>;
export type UserStatusDto = Static<typeof UserStatusSchema>;
export type AuthMeDto = Static<typeof AuthMeSchema>;
export type RegisterRequest = Static<typeof RegisterRequestSchema>;
export type ConfirmRequest = Static<typeof ConfirmRequestSchema>;
export type ResendRequest = Static<typeof ResendRequestSchema>;
export type LoginRequest = Static<typeof LoginRequestSchema>;
export type ForgotRequest = Static<typeof ForgotRequestSchema>;
export type ResetRequest = Static<typeof ResetRequestSchema>;
export type MeUpdate = Static<typeof MeUpdateSchema>;
export type MeUpdateRequest = Static<typeof MeUpdateSchema>;
export type ChangePasswordRequest = Static<typeof ChangePasswordSchema>;
export type MfaVerifySetupRequest = Static<typeof MfaVerifySetupSchema>;
export type AuthOkDto = Static<typeof AuthOkSchema>;
export type LoginSuccessDto = Static<typeof LoginSuccessSchema>;
export type LoginChallengeDto = Static<typeof LoginChallengeSchema>;
export type MfaSetupDto = Static<typeof MfaSetupSchema>;

export type UserRole = UserRoleDto;
export type UserStatus = UserStatusDto;
export type AuthMe = AuthMeDto;
export type ChangePassword = ChangePasswordRequest;
export type MfaVerifySetup = MfaVerifySetupRequest;
export type AuthOk = AuthOkDto;
export type LoginSuccess = LoginSuccessDto;
export type MfaSetup = MfaSetupDto;
export type MeUpdateDto = MeUpdate;
export type ChangePasswordDto = ChangePasswordRequest;
export type MfaVerifySetupDto = MfaVerifySetupRequest;
