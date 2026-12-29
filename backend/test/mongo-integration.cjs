const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const { BadRequestException } = require('@nestjs/common');
const id = () => new mongoose.Types.ObjectId();

function assertOneSuccess(results) {
  assert.equal(results.filter(r => r.status === 'fulfilled').length, 1);
  for (const result of results) {
    if (result.status === 'rejected') {
      assert.ok(result.reason instanceof BadRequestException, String(result.reason));
    }
  }
}

async function main() {
  const port = process.argv[2];
  assert.match(port, /^\d+$/);
  await mongoose.connect(
    `mongodb://127.0.0.1:${port}/test_${id()}?directConnection=true&replicaSet=rs0`,
    { serverSelectionTimeoutMS: 6000 },
  );

  const { OrdersService } = require('../src/orders/orders.service');
  const { OrderSchema } = require('../src/orders/entities/order.entity');
  const { OrderStatus } = require('../src/orders/enums/order_status.enum');
  const { InventoryService } = require('../src/inventory/inventory.service');
  const Order = mongoose.model('Order', OrderSchema);
  const Product = mongoose.model('Product', new mongoose.Schema({
    stock: Number, sold: Number, isDeleted: Boolean,
  }));
  const Log = mongoose.model('Log', new mongoose.Schema({ change: Number }));
  await Promise.all([Order.init(), Product.init(), Log.init()]);
  const product = await Product.create({ stock: 1, sold: 2 });
  const userId = id();
  const orderId = id();
  const inventory = new InventoryService(Log, Product);
  const service = new OrdersService(Order, Product, inventory, {
    async decrementUsage() { throw new Error('coupon failure'); },
  });
  await Order.collection.insertOne({
    _id: orderId, userId, status: OrderStatus.PENDING,
    items: [{ productId: product._id, quantity: 2 }],
    coupons: [{ code: 'sale' }],
  });
  const cancel = () => service.cancelOrder(String(orderId), { userId: String(userId) });
  await assert.rejects(cancel, /coupon failure/);
  assert.equal((await Order.findById(orderId)).status, OrderStatus.PENDING);
  assert.equal((await Product.findById(product._id)).stock, 1);
  assert.equal((await Product.findById(product._id)).sold, 2);
  assert.equal(await Log.countDocuments(), 0);
  console.log('PASS cancellation rolled back after coupon failure');

  await Order.collection.updateOne({ _id: orderId }, { $set: { coupons: [] } });
  assertOneSuccess(await Promise.allSettled([cancel(), cancel()]));
  assert.equal((await Product.findById(product._id)).stock, 3);
  assert.equal((await Product.findById(product._id)).sold, 0);
  assert.equal((await Order.findById(orderId)).status, OrderStatus.CANCELLED);
  assert.equal(await Log.countDocuments(), 1);
  console.log('PASS concurrent cancellations restore inventory once');
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
}).finally(() => mongoose.disconnect());
