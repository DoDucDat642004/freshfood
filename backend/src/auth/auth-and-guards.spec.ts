import {
  BadRequestException,
  ExecutionContext,
  ForbiddenException,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Reflector } from '@nestjs/core';
import * as bcrypt from 'bcrypt';
import { Types } from 'mongoose';
import { AuthService } from './auth.service';
import { AuthController } from './auth.controller';
import { AuthenticationGuard } from 'src/guards/authentication.guard';
import { AuthorizationGuard } from 'src/guards/authorization.guard';
import { Resource } from 'src/roles/enums/resource.enum';
import { Action } from 'src/roles/enums/action.enum';

function createHttpContext(
  req: Record<string, any>,
  handler = () => undefined,
  cls = class TestCtrl {},
): ExecutionContext {
  return {
    switchToHttp: () => ({ getRequest: () => req }),
    getHandler: () => handler,
    getClass: () => cls,
  } as unknown as ExecutionContext;
}

describe('AuthService, AuthController & Security Guards', () => {
  let refreshTokenModel: { updateOne: jest.Mock; findOne: jest.Mock };
  let resetTokenModel: { create: jest.Mock; findOneAndDelete: jest.Mock };
  let userModel: { findById: jest.Mock };
  let jwtService: JwtService;
  let mailService: { sendPasswordResetEmail: jest.Mock };
  let rolesService: { getRoleById: jest.Mock; getRoleByName: jest.Mock };
  let usersService: {
    findByEmail: jest.Mock;
    createCustomer: jest.Mock;
    findById: jest.Mock;
    getUserPermissions: jest.Mock;
  };
  let authService: AuthService;
  let authController: AuthController;

  beforeEach(() => {
    refreshTokenModel = { updateOne: jest.fn(), findOne: jest.fn() };
    resetTokenModel = { create: jest.fn(), findOneAndDelete: jest.fn() };
    userModel = { findById: jest.fn() };
    jwtService = new JwtService({ secret: 'unit-test-jwt-secret-key-2026' });
    mailService = { sendPasswordResetEmail: jest.fn() };
    rolesService = { getRoleById: jest.fn(), getRoleByName: jest.fn() };
    usersService = {
      findByEmail: jest.fn(),
      createCustomer: jest.fn(),
      findById: jest.fn(),
      getUserPermissions: jest.fn(),
    };

    authService = new AuthService(
      refreshTokenModel as any,
      resetTokenModel as any,
      userModel as any,
      jwtService,
      mailService as any,
      rolesService as any,
      usersService as any,
    );
    authController = new AuthController(authService);
  });

  describe('AuthService & AuthController', () => {
    it('signs up a new customer, hashes password, resolves role, and stores refresh token', async () => {
      const userId = new Types.ObjectId();
      usersService.findByEmail.mockResolvedValue(null);
      usersService.createCustomer.mockImplementation(async (data) => ({
        _id: userId,
        ...data,
      }));
      usersService.findById.mockResolvedValue({
        _id: userId,
        roleId: { name: 'Customer' },
      });

      const res = await authController.signup({
        name: 'Nguyen Van A',
        email: 'a@example.com',
        password: 'Password@123',
      });

      expect(res.user).toEqual({
        name: 'Nguyen Van A',
        email: 'a@example.com',
        role: 'Customer',
      });
      expect(res.accessToken).toBeTruthy();
      expect(res.refreshToken).toMatch(/^[0-9a-f-]{36}$/i);
      const savedArg = usersService.createCustomer.mock.calls[0][0];
      expect(await bcrypt.compare('Password@123', savedArg.password)).toBe(true);
      expect(refreshTokenModel.updateOne).toHaveBeenCalledWith(
        { userId: userId.toString() },
        expect.objectContaining({
          $set: expect.objectContaining({ token: res.refreshToken }),
        }),
        { upsert: true },
      );
    });

    it('rejects signup when email already exists', async () => {
      usersService.findByEmail.mockResolvedValue({ _id: 'u1' });
      await expect(
        authService.signup({
          name: 'Dup',
          email: 'dup@example.com',
          password: 'Password@123',
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('enforces active status, bcrypt password match, and roleId lookup during login', async () => {
      const userId = new Types.ObjectId();
      const passwordHash = await bcrypt.hash('Correct@123', 4);

      usersService.findByEmail.mockResolvedValueOnce(null);
      await expect(
        authController.login({ email: 'none@example.com', password: 'x' }),
      ).rejects.toThrow(BadRequestException);

      usersService.findByEmail.mockResolvedValueOnce({
        _id: userId,
        isActive: false,
        password: passwordHash,
      });
      await expect(
        authService.login({ email: 'locked@example.com', password: 'Correct@123' }),
      ).rejects.toThrow('Tài khoản của bạn đã bị khóa');

      usersService.findByEmail.mockResolvedValueOnce({
        _id: userId,
        isActive: true,
        password: passwordHash,
      });
      await expect(
        authService.login({ email: 'u@example.com', password: 'WrongPassword' }),
      ).rejects.toThrow('Email hoặc mật khẩu không đúng');

      const roleObjId = new Types.ObjectId();
      usersService.findByEmail.mockResolvedValueOnce({
        _id: userId,
        email: 'staff@example.com',
        name: 'Staff One',
        avatar: 'avatar.png',
        isActive: true,
        password: passwordHash,
        roleId: roleObjId,
      });
      rolesService.getRoleById.mockResolvedValue({ name: 'Manager' });

      const loginRes = await authController.login({
        email: 'staff@example.com',
        password: 'Correct@123',
      });
      expect(loginRes.role).toBe('Manager');
      expect(loginRes.name).toBe('Staff One');
      expect(loginRes.accessToken).toBeTruthy();
    });

    it('rotates refresh tokens and rejects expired or inactive-user tokens', async () => {
      refreshTokenModel.findOne.mockResolvedValueOnce(null);
      await expect(
        authController.refreshTokens({ refreshToken: 'expired' }),
      ).rejects.toThrow(UnauthorizedException);

      const uid = new Types.ObjectId();
      refreshTokenModel.findOne.mockResolvedValueOnce({ userId: uid });
      usersService.findById.mockResolvedValueOnce({ _id: uid, isActive: false });
      await expect(authService.refreshTokens('valid-but-banned')).rejects.toThrow(
        UnauthorizedException,
      );

      refreshTokenModel.findOne.mockResolvedValueOnce({ userId: uid });
      usersService.findById.mockResolvedValueOnce({
        _id: uid,
        email: 'active@example.com',
        isActive: true,
      });
      const rotated = await authController.refreshTokens({
        refreshToken: 'good-token',
      });
      expect(rotated.accessToken).toBeTruthy();
      expect(rotated.refreshToken).toBeTruthy();
    });

    it('validates old password and OAuth-only accounts in changePassword', async () => {
      userModel.findById.mockReturnValueOnce({
        select: () => Promise.resolve(null),
      });
      await expect(
        authService.changePassword('u1', 'old', 'new'),
      ).rejects.toThrow('User not found');

      userModel.findById.mockReturnValueOnce({
        select: () => Promise.resolve({ _id: 'u1', password: '' }),
      });
      await expect(
        authService.changePassword('u1', 'old', 'new'),
      ).rejects.toThrow('Google');

      const currentHash = await bcrypt.hash('OldSecret@1', 4);
      const saveSpy = jest.fn();
      const userDoc = { _id: 'u1', password: currentHash, save: saveSpy };

      userModel.findById.mockReturnValueOnce({
        select: () => Promise.resolve(userDoc),
      });
      await expect(
        authService.changePassword('u1', 'WrongOld', 'NewSecret@2'),
      ).rejects.toThrow('Mật khẩu cũ không đúng');

      userModel.findById.mockReturnValueOnce({
        select: () => Promise.resolve(userDoc),
      });
      const res = await authController.changePassword(
        { oldPassword: 'OldSecret@1', newPassword: 'NewSecret@2' },
        { userId: 'u1' },
      );
      expect(saveSpy).toHaveBeenCalledTimes(1);
      expect(await bcrypt.compare('NewSecret@2', userDoc.password)).toBe(true);
      expect(res.newData.passwordChanged).toBe(true);
    });

    it('handles forgotPassword and resetPassword lifecycle end-to-end', async () => {
      usersService.findByEmail.mockResolvedValueOnce(null);
      await expect(
        authController.forgotPassword({ email: 'missing@example.com' }),
      ).rejects.toThrow('Email không tồn tại');

      const uid = new Types.ObjectId();
      usersService.findByEmail.mockResolvedValueOnce({ _id: uid });
      const forgotRes = await authController.forgotPassword({
        email: 'user@example.com',
      });
      expect(forgotRes.message).toContain('email');
      const createdToken = resetTokenModel.create.mock.calls[0][0].token;
      expect(mailService.sendPasswordResetEmail).toHaveBeenCalledWith(
        'user@example.com',
        createdToken,
      );

      resetTokenModel.findOneAndDelete.mockResolvedValueOnce(null);
      await expect(
        authController.resetPassword({
          newPassword: 'NewPassword@1',
          resetToken: 'invalid-token',
        }),
      ).rejects.toThrow('không hợp lệ hoặc đã hết hạn');

      resetTokenModel.findOneAndDelete.mockResolvedValueOnce({ userId: uid });
      usersService.findById.mockResolvedValueOnce(null);
      await expect(
        authService.resetPassword('NewPassword@1', createdToken),
      ).rejects.toThrow('User not found');

      const saveSpy = jest.fn();
      const targetUser = { _id: uid, password: 'old', save: saveSpy };
      resetTokenModel.findOneAndDelete.mockResolvedValueOnce({ userId: uid });
      usersService.findById.mockResolvedValueOnce(targetUser);

      const resetRes = await authController.resetPassword({
        newPassword: 'ResetPassword@9',
        resetToken: createdToken,
      });
      expect(saveSpy).toHaveBeenCalled();
      expect(await bcrypt.compare('ResetPassword@9', targetUser.password)).toBe(
        true,
      );
      expect(resetRes.newData.passwordReset).toBe(true);
    });

    it('verifies Google ID tokens, blocks unverified or banned users, and links or creates accounts', async () => {
      const verifySpy = jest.spyOn(
        (authService as any).googleClient,
        'verifyIdToken',
      );

      verifySpy.mockResolvedValueOnce({ getPayload: () => null });
      await expect(authController.googleLogin('bad-tok')).rejects.toThrow(
        UnauthorizedException,
      );

      verifySpy.mockResolvedValueOnce({
        getPayload: () => ({ email: 'u@g.com', email_verified: false }),
      });
      await expect(authService.loginWithGoogle('unverified')).rejects.toThrow(
        UnauthorizedException,
      );

      verifySpy.mockResolvedValueOnce({
        getPayload: () => ({
          email: 'banned@g.com',
          email_verified: true,
          sub: 'gid-1',
        }),
      });
      usersService.findByEmail.mockResolvedValueOnce({ isActive: false });
      await expect(authService.loginWithGoogle('banned')).rejects.toThrow(
        BadRequestException,
      );

      const existingSave = jest.fn();
      const existingUid = new Types.ObjectId();
      verifySpy.mockResolvedValueOnce({
        getPayload: () => ({
          email: 'Existing@G.com',
          email_verified: true,
          sub: 'gid-existing',
        }),
      });
      usersService.findByEmail.mockResolvedValueOnce({
        _id: existingUid,
        email: 'existing@g.com',
        name: 'Existing',
        isActive: true,
        googleId: '',
        save: existingSave,
      });
      const linked = await authController.googleLogin('link-token');
      expect(existingSave).toHaveBeenCalled();
      expect(linked.user.email).toBe('existing@g.com');

      const newUid = new Types.ObjectId();
      const roleId = new Types.ObjectId();
      verifySpy.mockResolvedValueOnce({
        getPayload: () => ({
          email: 'brandnew@g.com',
          email_verified: true,
          name: '  ',
          picture: 'pic.jpg',
          sub: 'gid-new',
        }),
      });
      usersService.findByEmail.mockResolvedValueOnce(null);
      rolesService.getRoleByName.mockResolvedValueOnce({ _id: roleId });
      usersService.createCustomer.mockImplementationOnce(async (d) => ({
        _id: newUid,
        ...d,
      }));

      const provisioned = await authService.loginWithGoogle('new-token');
      expect(provisioned.name).toBe('brandnew');
      expect(provisioned.role).toBe('Customer');
    });
  });

  describe('AuthenticationGuard & AuthorizationGuard', () => {
    const prevSecret = process.env.JWT_SECRET;

    afterEach(() => {
      process.env.JWT_SECRET = prevSecret;
    });

    it('enforces JWT bearer verification and respects @OptionalAuth metadata', () => {
      const reflector = {
        getAllAndOverride: jest.fn(),
      } as unknown as Reflector;
      const guard = new AuthenticationGuard(jwtService, reflector);

      (reflector.getAllAndOverride as jest.Mock).mockReturnValueOnce(true);
      expect(guard.canActivate(createHttpContext({ headers: {} }))).toBe(true);

      (reflector.getAllAndOverride as jest.Mock).mockReturnValueOnce(false);
      expect(() =>
        guard.canActivate(createHttpContext({ headers: { authorization: 'Basic abc' } })),
      ).toThrow(UnauthorizedException);

      delete process.env.JWT_SECRET;
      (reflector.getAllAndOverride as jest.Mock).mockReturnValueOnce(false);
      expect(() =>
        guard.canActivate(
          createHttpContext({ headers: { authorization: 'Bearer tok' } }),
        ),
      ).toThrow('Cấu hình xác thực chưa sẵn sàng');

      process.env.JWT_SECRET = 'unit-test-jwt-secret-key-2026';
      (reflector.getAllAndOverride as jest.Mock).mockReturnValueOnce(true);
      expect(
        guard.canActivate(
          createHttpContext({ headers: { authorization: 'Bearer bad.jwt.tok' } }),
        ),
      ).toBe(true);

      (reflector.getAllAndOverride as jest.Mock).mockReturnValueOnce(false);
      expect(() =>
        guard.canActivate(
          createHttpContext({ headers: { authorization: 'Bearer bad.jwt.tok' } }),
        ),
      ).toThrow('Invalid Token');

      const validToken = jwtService.sign(
        { userId: 'u-99', email: 'admin@ff.vn', role: 'Admin' },
        { secret: process.env.JWT_SECRET },
      );
      const req: Record<string, any> = {
        headers: { authorization: `Bearer ${validToken}` },
      };
      (reflector.getAllAndOverride as jest.Mock).mockReturnValueOnce(false);
      expect(guard.canActivate(createHttpContext(req))).toBe(true);
      expect(req.user).toEqual({
        userId: 'u-99',
        email: 'admin@ff.vn',
        role: 'Admin',
      });
      expect(req.userId).toBe('u-99');
    });

    it('enforces resource and action RBAC permissions in AuthorizationGuard', async () => {
      const getOverride = jest.fn();
      const guard = new AuthorizationGuard(
        { getAllAndOverride: getOverride } as unknown as Reflector,
        usersService as any,
      );

      getOverride.mockReturnValueOnce(undefined).mockReturnValueOnce(false);
      await expect(guard.canActivate(createHttpContext({}))).resolves.toBe(true);

      const requiredPerms = [
        { resource: Resource.products, actions: [Action.create, Action.update] },
      ];

      getOverride.mockReturnValueOnce(requiredPerms).mockReturnValueOnce(false);
      await expect(guard.canActivate(createHttpContext({}))).rejects.toThrow(
        UnauthorizedException,
      );

      getOverride.mockReturnValueOnce(requiredPerms).mockReturnValueOnce(false);
      usersService.getUserPermissions.mockResolvedValueOnce([
        { resource: Resource.blogs, actions: [Action.read] },
      ]);
      await expect(
        guard.canActivate(createHttpContext({ userId: 'u1' })),
      ).rejects.toThrow(ForbiddenException);

      getOverride.mockReturnValueOnce(requiredPerms).mockReturnValueOnce(false);
      usersService.getUserPermissions.mockResolvedValueOnce([
        { resource: Resource.products, actions: [Action.create] },
      ]);
      await expect(
        guard.canActivate(createHttpContext({ user: { userId: 'u1' } })),
      ).rejects.toThrow('không đủ quyền');

      getOverride.mockReturnValueOnce(requiredPerms).mockReturnValueOnce(false);
      usersService.getUserPermissions.mockRejectedValueOnce(
        new Error('Role not found for user'),
      );
      await expect(
        guard.canActivate(createHttpContext({ userId: 'u1' })),
      ).rejects.toThrow('Role not found for user');

      getOverride.mockReturnValueOnce(requiredPerms).mockReturnValueOnce(false);
      usersService.getUserPermissions.mockResolvedValueOnce([
        {
          resource: Resource.products,
          actions: [Action.create, Action.update, Action.delete],
        },
      ]);
      await expect(
        guard.canActivate(createHttpContext({ userId: 'u1' })),
      ).resolves.toBe(true);
    });
  });
});
