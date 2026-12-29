import { PermissionSchema } from './roles/entities/role.schema';
import { InventoryLogSchema } from './inventory/entities/inventory.entity';
import { CouponSchema } from './coupons/entities/coupon.entity';
import { OrderSchema } from './orders/entities/order.entity';
import { ContactSchema } from './contacts/entities/contacts.entity';
import { UserSchema } from './users/entities/user.entity';

describe('Mongoose enum schema contracts', () => {
  it.each([
    ['Permission.resource', () => PermissionSchema.path('resource')],
    ['InventoryLog.type', () => InventoryLogSchema.path('type')],
    ['Coupon.type', () => CouponSchema.path('type')],
    ['Order.status', () => OrderSchema.path('status')],
    ['Order.paymentStatus', () => OrderSchema.path('paymentStatus')],
    ['Contact.status', () => ContactSchema.path('status')],
    ['User.gender', () => UserSchema.path('gender')],
  ] as const)('registers %s as a string enum', (_label, readPath) => {
    expect(readPath()).toMatchObject({ instance: 'String', options: { enum: expect.anything() } });
  });
});
