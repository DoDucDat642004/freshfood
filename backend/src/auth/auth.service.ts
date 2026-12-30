import {
  Injectable,
  BadRequestException,
  UnauthorizedException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import * as bcrypt from 'bcrypt';
import { randomBytes, randomUUID } from 'crypto';
import { SignUpDto } from './dtos/signup.dto';
import { LoginDto } from './dtos/login.dto';
import { JwtService } from '@nestjs/jwt';
import { RefreshToken } from './entities/refresh-token.entity';
import { ResetToken } from './entities/reset-token.entity';
import { MailService } from '../mail/mail.service';
import { RolesService } from 'src/roles/roles.service';
import { UsersService } from 'src/users/users.service';
import { OAuth2Client } from 'google-auth-library';
import { User, UserDocument } from 'src/users/entities/user.entity';

@Injectable()
export class AuthService {
  private googleClient = new OAuth2Client(process.env.GOOGLE_CLIENT_ID);

  constructor(
    @InjectModel(RefreshToken.name)
    private refreshTokenModel: Model<RefreshToken>,
    @InjectModel(ResetToken.name) private resetTokenModel: Model<ResetToken>,
    @InjectModel(User.name) private userModel: Model<UserDocument>,
    private jwtService: JwtService,
    private mailService: MailService,
    private rolesService: RolesService,
    private usersService: UsersService,
  ) {}

  private async resolveRoleName(user: { roleId?: unknown } | null | undefined, fallback = 'Customer'): Promise<string> {
    if (user?.roleId && typeof user.roleId === 'object' && 'name' in user.roleId && typeof (user.roleId as { name?: unknown }).name === 'string') {
      return (user.roleId as { name: string }).name;
    }
    if (user?.roleId && typeof this.rolesService?.getRoleById === 'function') {
      const roleIdStr = typeof user.roleId === 'string' ? user.roleId : String(user.roleId);
      const role = await this.rolesService.getRoleById(roleIdStr);
      if (role?.name) return role.name;
    }
    return fallback;
  }

  async signup(signUpDto: SignUpDto) {
    const { name, email, password } = signUpDto;

    const exists = await this.usersService.findByEmail(email);
    if (exists) throw new BadRequestException('Email đã tồn tại');

    const hashPassword = await bcrypt.hash(password, 10);
    const newUser = await this.usersService.createCustomer({
      name,
      email,
      password: hashPassword,
    });

    const userWithRole = await this.usersService.findById(
      newUser._id.toString(),
    );
    const roleName = await this.resolveRoleName(userWithRole, 'Customer');

    const tokens = await this.generateUserTokens(
      newUser._id.toString(),
      newUser.email,
      roleName,
    );

    return {
      ...tokens,
      _id: newUser._id,
      user: { name: newUser.name, email: newUser.email, role: roleName },
    };
  }

  async login(loginDto: LoginDto) {
    const { email, password } = loginDto;
    const user = await this.usersService.findByEmail(email);

    if (!user) throw new BadRequestException('Email hoặc mật khẩu không đúng');
    if (!user.isActive) {
      throw new BadRequestException('Tài khoản của bạn đã bị khóa');
    }

    const passMatches = await bcrypt.compare(password, user.password);
    if (!passMatches) {
      throw new BadRequestException('Email hoặc mật khẩu không đúng');
    }

    const roleName = await this.resolveRoleName(user, 'Unknown');
    const tokens = await this.generateUserTokens(
      user._id.toString(),
      user.email,
      roleName,
    );

    return {
      ...tokens,
      _id: user._id,
      userId: user._id,
      role: roleName,
      name: user.name,
      avatar: user.avatar,
    };
  }

  async storeRefreshToken(token: string, userId: string) {
    const expiryDate = new Date();
    expiryDate.setDate(expiryDate.getDate() + 7);

    await this.refreshTokenModel.updateOne(
      { userId },
      { $set: { expiryDate, token } },
      { upsert: true },
    );
  }

  async refreshTokens(refreshToken: string) {
    const tokenEntry = await this.refreshTokenModel.findOne({
      token: refreshToken,
      expiryDate: { $gte: new Date() },
    });

    if (!tokenEntry) {
      throw new UnauthorizedException(
        'Refresh token không hợp lệ hoặc đã hết hạn',
      );
    }

    const user = await this.usersService.findById(tokenEntry.userId.toString());
    if (!user || !user.isActive) {
      throw new UnauthorizedException('User not found or inactive');
    }

    const roleName = await this.resolveRoleName(user, 'Unknown');
    return this.generateUserTokens(user._id.toString(), user.email, roleName);
  }

  async generateUserTokens(userId: string, email: string, role: string) {
    const accessToken = this.jwtService.sign(
      { userId, email, role },
      { expiresIn: '1d' },
    );

    const refreshToken = randomUUID();
    await this.storeRefreshToken(refreshToken, userId);

    return {
      accessToken,
      refreshToken,
    };
  }

  async changePassword(
    userId: string,
    oldPassword: string,
    newPassword: string,
  ) {
    const user = await this.userModel.findById(userId).select('+password');
    if (!user) throw new BadRequestException('User not found');

    if (!user.password) {
      throw new BadRequestException(
        'Tài khoản đăng nhập bằng Google không thể đổi mật khẩu.',
      );
    }

    const isOldPasswordValid = await bcrypt.compare(oldPassword, user.password);
    if (!isOldPasswordValid) {
      throw new BadRequestException('Mật khẩu cũ không đúng');
    }

    user.password = await bcrypt.hash(newPassword, 10);
    await user.save();

    return {
      message: 'Đổi mật khẩu thành công',
      oldData: { _id: userId, passwordChanged: false },
      newData: { _id: userId, passwordChanged: true },
    };
  }

  async forgotPassword(email: string) {
    const user = await this.usersService.findByEmail(email);
    if (!user) {
      throw new BadRequestException('Email không tồn tại trong hệ thống');
    }

    const expireDate = new Date();
    expireDate.setHours(expireDate.getHours() + 1);
    const resetToken = randomBytes(48).toString('base64url');

    await this.resetTokenModel.create({
      token: resetToken,
      userId: user._id,
      expiryDate: expireDate,
    });

    await this.mailService.sendPasswordResetEmail(email, resetToken);

    return { message: 'Link đặt lại mật khẩu đã được gửi vào email của bạn' };
  }

  async resetPassword(newPassword: string, resetToken: string) {
    const tokenEntry = await this.resetTokenModel.findOneAndDelete({
      token: resetToken,
      expiryDate: { $gte: new Date() },
    });

    if (!tokenEntry) {
      throw new BadRequestException(
        'Link đặt lại mật khẩu không hợp lệ hoặc đã hết hạn',
      );
    }

    const user = await this.usersService.findById(tokenEntry.userId.toString());
    if (!user) throw new BadRequestException('User not found');

    user.password = await bcrypt.hash(newPassword, 10);
    await user.save();

    return {
      message: 'Đặt lại mật khẩu thành công',
      oldData: { _id: user._id, passwordReset: false },
      newData: { _id: user._id, passwordReset: true },
    };
  }

  async loginWithGoogle(token: string) {
    const ticket = await this.googleClient.verifyIdToken({
      idToken: token,
      audience: process.env.GOOGLE_CLIENT_ID,
    });
    const payload = ticket.getPayload();

    if (!payload) {
      throw new UnauthorizedException('Token Google không hợp lệ');
    }

    const { email, email_verified: emailVerified, name, picture, sub: googleId } =
      payload;

    if (!email || !emailVerified) {
      throw new UnauthorizedException(
        'Tài khoản Google chưa xác thực địa chỉ email',
      );
    }

    const normalizedEmail = email.trim().toLowerCase();
    let user = await this.usersService.findByEmail(normalizedEmail);

    if (user) {
      if (!user.isActive) {
        throw new BadRequestException('Tài khoản của bạn đã bị khóa');
      }
      if (!user.googleId) {
        user.googleId = googleId;
        user.authType = 'google';
        await user.save();
      }
    } else {
      const customerRole = await this.rolesService.getRoleByName('Customer');
      user = await this.usersService.createCustomer({
        email: normalizedEmail,
        name: name?.trim() || normalizedEmail.split('@')[0],
        avatar: picture,
        googleId,
        roleId: customerRole?._id ? customerRole._id.toString() : undefined,
        authType: 'google',
        password: '',
        isActive: true,
      });
    }

    const roleName = await this.resolveRoleName(user, 'Customer');
    const tokens = await this.generateUserTokens(
      user._id.toString(),
      user.email,
      roleName,
    );

    return {
      ...tokens,
      _id: user._id,
      userId: user._id,
      role: roleName,
      name: user.name,
      avatar: user.avatar,
      user: {
        _id: user._id,
        name: user.name,
        email: user.email,
        avatar: user.avatar,
        role: roleName,
      },
    };
  }
}
