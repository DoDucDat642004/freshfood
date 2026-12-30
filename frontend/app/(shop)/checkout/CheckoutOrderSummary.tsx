"use client";

import React from "react";
import { CheckCircle, Loader2, Tag, X } from "lucide-react";

interface SummaryCartItem {
  id: string;
  name: string;
  price: number;
  quantity: number;
  image?: string;
}

interface SummaryCoupon {
  code: string;
  type: "PERCENT" | "FIXED";
  value: number;
  minOrderValue?: number;
}

export function CheckoutOrderSummary({
  cart,
  totalPrice,
  shippingFee,
  freeShipThreshold,
  couponInput,
  setCouponInput,
  handleAddCoupon,
  appliedCoupons,
  handleRemoveCoupon,
  totalDiscount,
  isProcessing,
}: {
  cart: SummaryCartItem[];
  totalPrice: number;
  shippingFee: number;
  freeShipThreshold: number;
  couponInput: string;
  setCouponInput: (val: string) => void;
  handleAddCoupon: () => void;
  appliedCoupons: SummaryCoupon[];
  handleRemoveCoupon: (code: string) => void;
  totalDiscount: number;
  isProcessing: boolean;
}) {
  return (
    <div className="lg:w-1/3 animate-fade-up">
      <div className="bg-white p-6 rounded-2xl shadow-sm border border-gray-100 sticky top-24">
        <h3 className="text-lg font-bold border-b border-gray-100 pb-4 mb-4">
          Đơn hàng ({cart.length} món)
        </h3>

        <div className="space-y-4 max-h-60 overflow-y-auto pr-2 mb-4 custom-scrollbar">
          {cart.map((item) => (
            <div key={item.id} className="flex gap-3">
              <div className="w-14 h-14 bg-gray-50 rounded-lg flex items-center justify-center text-xl shrink-0 overflow-hidden border border-gray-200">
                {item.image ? (
                  <img
                    src={item.image}
                    className="w-full h-full object-contain p-1"
                    alt={item.name}
                  />
                ) : (
                  <span>📦</span>
                )}
              </div>
              <div className="flex-1">
                <h4 className="font-bold text-sm line-clamp-1">{item.name}</h4>
                <div className="flex justify-between text-xs text-gray-500 mt-1">
                  <span>SL: {item.quantity}</span>
                  <span>{(item.price * item.quantity).toLocaleString()}đ</span>
                </div>
              </div>
            </div>
          ))}
        </div>

        <div className="border-t border-gray-100 pt-4 space-y-2 text-sm">
          <div className="flex justify-between">
            <span className="text-gray-600">Tạm tính</span>
            <span className="font-bold">{totalPrice.toLocaleString()}đ</span>
          </div>
          <div className="flex justify-between">
            <span className="text-gray-600">Phí vận chuyển</span>
            <span
              className={
                shippingFee === 0 ? "text-green-600 font-bold" : "font-medium"
              }
            >
              {shippingFee === 0
                ? "Miễn phí"
                : `${shippingFee.toLocaleString()}đ`}
            </span>
          </div>
          {shippingFee > 0 && (
            <div className="text-xs text-orange-500 italic mt-1">
              Mua thêm {(freeShipThreshold - totalPrice).toLocaleString()}đ để
              được Freeship!
            </div>
          )}

          <div className="mb-4 mt-4">
            <div className="flex gap-2 mb-2">
              <input
                type="text"
                placeholder="Nhập mã giảm giá"
                className="border rounded-lg px-3 py-2 w-full uppercase"
                value={couponInput}
                onChange={(e) => setCouponInput(e.target.value)}
                onKeyDown={(e) =>
                  e.key === "Enter" && (e.preventDefault(), handleAddCoupon())
                }
              />
              <button
                type="button"
                onClick={handleAddCoupon}
                className="bg-slate-800 text-white px-4 rounded-lg font-bold whitespace-nowrap hover:bg-slate-700 transition"
              >
                Áp dụng
              </button>
            </div>

            {appliedCoupons.length > 0 && (
              <div className="flex flex-col gap-2">
                {appliedCoupons.map((coupon) => {
                  const isValid = totalPrice >= (coupon.minOrderValue || 0);
                  return (
                    <div
                      key={coupon.code}
                      className={`flex items-center justify-between px-2 py-1 rounded-md text-xs font-bold border ${
                        isValid
                          ? "bg-green-50 text-green-700 border-green-200"
                          : "bg-red-50 text-red-600 border-red-200"
                      }`}
                    >
                      <div className="flex items-center gap-1">
                        <Tag size={12} /> {coupon.code}
                        {!isValid && (
                          <span className="text-[10px] font-normal italic ml-1">
                            (Chưa đủ điều kiện)
                          </span>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => handleRemoveCoupon(coupon.code)}
                        className="hover:text-red-500 ml-1"
                      >
                        <X size={12} />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="border-t border-gray-100 mt-4 pt-4 space-y-2 text-sm">
            {totalDiscount > 0 && (
              <div className="flex justify-between text-green-600 font-bold">
                <span>Giảm giá</span>
                <span>-{totalDiscount.toLocaleString()}đ</span>
              </div>
            )}
            <div className="flex justify-between text-xl font-bold text-slate-900 pt-2 border-t border-gray-50 mt-2">
              <span>Tổng cộng</span>
              <span>
                {(totalPrice + shippingFee - totalDiscount).toLocaleString()}đ
              </span>
            </div>
          </div>
        </div>

        <button
          type="submit"
          disabled={isProcessing}
          className="w-full mt-6 bg-slate-900 hover:bg-green-600 text-white py-4 rounded-xl font-bold transition flex items-center justify-center gap-2 disabled:opacity-70 disabled:cursor-not-allowed transform hover:scale-[1.02] shadow-lg"
        >
          {isProcessing ? (
            <Loader2 className="animate-spin" />
          ) : (
            <CheckCircle />
          )}
          {isProcessing ? "Đang xử lý..." : "Đặt Hàng Ngay"}
        </button>

        <p className="text-xs text-center text-gray-400 mt-4">
          Bằng cách đặt hàng, bạn đồng ý với điều khoản sử dụng của FreshFood.
        </p>
      </div>
    </div>
  );
}
