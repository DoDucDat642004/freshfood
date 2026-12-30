"use client";

import React, { useState, useEffect } from "react";
import { useRouter } from "next/navigation";

// Libraries
import { useForm, SubmitHandler } from "react-hook-form";
import axios from "axios";
import copy from "clipboard-copy";
import { toast } from "sonner";

// Icons
import {
  MapPin,
  Phone,
  User,
  CreditCard,
  Truck,
  CheckCircle,
  Loader2,
  Tag,
  X,
  Copy,
  QrCode,
} from "lucide-react";

// Internal Services & Contexts
import { useCart } from "@/contexts/CartContext";
import { orderService } from "@/services/order.service";
import { couponService } from "@/services/coupon.service";
import { BANK_INFO } from "@/config/bank.config";
import CouponList from "@/app/components/shop/coupon_list";
import { userService } from "@/services/user.service";

interface Location {
  id: string;
  name: string;
}

interface Coupon {
  code: string;
  type: "PERCENT" | "FIXED";
  value: number;
  minOrderValue?: number;
}

interface CheckoutFormData {
  fullName: string;
  phone: string;
  cityName: string;
  districtName: string;
  wardName: string;
  street: string;
  note?: string;
}

import { BankTransferModal } from "./BankTransferModal";
import { CheckoutOrderSummary } from "./CheckoutOrderSummary";
import { Order } from "@/services/order.service";
import { getApiErrorMessage } from "@/lib/type-utils";

export default function CheckoutPage() {
  const router = useRouter();
  const { cart, totalPrice, clearCart } = useCart();
  const [isProcessing, setIsProcessing] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState<"cod" | "banking">("cod");
  const [isSuccess, setIsSuccess] = useState(false);

  // Modal State
  const [showPaymentModal, setShowPaymentModal] = useState(false);
  const [currentOrder, setCurrentOrder] = useState<Order | null>(null);

  // Address Location State
  const [provinces, setProvinces] = useState<Location[]>([]);
  const [districts, setDistricts] = useState<Location[]>([]);
  const [wards, setWards] = useState<Location[]>([]);

  // Selected IDs
  const [selectedProvinceId, setSelectedProvinceId] = useState("");
  const [selectedDistrictId, setSelectedDistrictId] = useState("");
  const [selectedWardId, setSelectedWardId] = useState("");

  // Coupon State
  const FREE_SHIP_THRESHOLD = 500000;
  const BASE_SHIP_FEE = 30000;
  const shippingFee = totalPrice >= FREE_SHIP_THRESHOLD ? 0 : BASE_SHIP_FEE;

  const [couponInput, setCouponInput] = useState("");
  const [appliedCoupons, setAppliedCoupons] = useState<Coupon[]>([]);
  const [totalDiscount, setTotalDiscount] = useState(0);

  // Form Hook
  const {
    register,
    handleSubmit,
    setValue,
    formState: { errors },
  } = useForm<CheckoutFormData>();

  useEffect(() => {
    const fetchProvinces = async () => {
      try {
        const res = await axios.get("https://esgoo.net/api-tinhthanh/1/0.htm");
        if (res.data.error === 0) setProvinces(res.data.data);
      } catch (error) {
        console.error("Lỗi lấy tỉnh thành:", error);
      }
    };
    fetchProvinces();
  }, []);

  // Hàm này phức tạp vì phải load tuần tự: Tỉnh -> Huyện -> Xã
  const loadAddressFromProfile = async (addressStr: string) => {
    try {
      const parts = addressStr.split(",").map((p) => p.trim());

      // Nếu không đủ 4 phần, chỉ điền số nhà
      if (parts.length < 4) {
        setValue("street", addressStr);
        return;
      }

      const street = parts.slice(0, parts.length - 3).join(" ");
      const wardName = parts[parts.length - 3]; // Xã
      const districtName = parts[parts.length - 2]; // Huyện
      const cityName = parts[parts.length - 1]; // Tỉnh

      setValue("street", street);

      // Gọi API lấy danh sách tỉnh (nếu chưa có) hoặc dùng state provinces hiện tại
      const resP = await axios.get("https://esgoo.net/api-tinhthanh/1/0.htm");
      const listProvinces = resP.data.data || [];
      setProvinces(listProvinces);

      const foundCity = listProvinces.find(
        (p: Location) => p.name === cityName || p.name.includes(cityName)
      );
      if (!foundCity) return; // Không tìm thấy tỉnh, dừng

      setSelectedProvinceId(foundCity.id);
      setValue("cityName", foundCity.name);

      const resD = await axios.get(
        `https://esgoo.net/api-tinhthanh/2/${foundCity.id}.htm`
      );
      const listDistricts = resD.data.data || [];
      setDistricts(listDistricts);

      const foundDistrict = listDistricts.find(
        (d: Location) => d.name === districtName || d.name.includes(districtName)
      );
      if (!foundDistrict) return;

      setSelectedDistrictId(foundDistrict.id);
      setValue("districtName", foundDistrict.name);

      const resW = await axios.get(
        `https://esgoo.net/api-tinhthanh/3/${foundDistrict.id}.htm`
      );
      const listWards = resW.data.data || [];
      setWards(listWards);

      const foundWard = listWards.find(
        (w: Location) => w.name === wardName || w.name.includes(wardName)
      );
      if (foundWard) {
        setSelectedWardId(foundWard.id);
        setValue("wardName", foundWard.name);
      }
    } catch (e) {
      console.error("Lỗi auto-fill address:", e);
    }
  };

  useEffect(() => {
    const init = async () => {
      // Load User Profile
      try {
        const user = await userService.getProfile();
        if (user) {
          setValue("fullName", user.name);
          setValue("phone", user.phone || "");

          const defaultAddr =
            user.addresses?.find((a) => a.isDefault) || user.addresses?.[0];
          if (defaultAddr && defaultAddr.address) {
            // Gọi hàm auto-fill
            await loadAddressFromProfile(defaultAddr.address);
          } else {
            // Nếu không có địa chỉ, load tỉnh mặc định
            const res = await axios.get(
              "https://esgoo.net/api-tinhthanh/1/0.htm"
            );
            if (res.data.error === 0) setProvinces(res.data.data);
          }
        } else {
          // Guest: chỉ load tỉnh
          const res = await axios.get(
            "https://esgoo.net/api-tinhthanh/1/0.htm"
          );
          if (res.data.error === 0) setProvinces(res.data.data);
        }
      } catch (error) {
        // Lỗi (chưa login): Load tỉnh bình thường
        const res = await axios.get("https://esgoo.net/api-tinhthanh/1/0.htm");
        if (res.data.error === 0) setProvinces(res.data.data);
      }
    };
    init();
  }, [setValue]);

  useEffect(() => {
    // Nếu giỏ hàng trống vì thanh toán thành công thì không chuyển sang page products
    if (cart.length === 0 && !showPaymentModal && !isSuccess && !currentOrder) {
      router.push("/products");
    }
  }, [cart, router, showPaymentModal, isSuccess]);

  useEffect(() => {
    let discountAmount = 0;

    // Lọc các mã hợp lệ (đủ minOrderValue)
    const validCoupons = appliedCoupons.filter((c) => {
      const minOrder = c.minOrderValue || 0;
      return totalPrice >= minOrder;
    });

    validCoupons.forEach((c) => {
      if (c.type === "PERCENT") {
        discountAmount += (totalPrice * Number(c.value)) / 100;
      } else {
        discountAmount += Number(c.value);
      }
    });

    // Đảm bảo giảm giá không vượt quá (Tổng tiền + Ship)
    const maxDiscount = totalPrice + shippingFee;
    setTotalDiscount(Math.min(discountAmount, maxDiscount));
  }, [appliedCoupons, totalPrice, shippingFee]);

  const handleProvinceChange = async (
    e: React.ChangeEvent<HTMLSelectElement>
  ) => {
    const provinceId = e.target.value;

    setSelectedProvinceId(provinceId);

    // Reset District & Ward
    setDistricts([]);
    setWards([]);
    setSelectedDistrictId("");
    setSelectedWardId("");

    // Reset value trong form
    setValue("districtName", "");
    setValue("wardName", "");

    // Set Name cho form
    const provinceName = provinces.find((p) => p.id === provinceId)?.name || "";

    setValue("cityName", provinceName, { shouldValidate: true });

    // Load Districts
    if (provinceId) {
      try {
        const res = await axios.get(
          `https://esgoo.net/api-tinhthanh/2/${provinceId}.htm`
        );
        if (res.data.error === 0) setDistricts(res.data.data);
      } catch (e) {
        console.error(e);
      }
    }
  };

  const handleDistrictChange = async (
    e: React.ChangeEvent<HTMLSelectElement>
  ) => {
    const districtId = e.target.value;

    setSelectedDistrictId(districtId);

    // Reset Ward
    setWards([]);
    setSelectedWardId("");
    setValue("wardName", "");

    // Set Name cho form
    const districtName = districts.find((d) => d.id === districtId)?.name || "";
    setValue("districtName", districtName, { shouldValidate: true });

    // Load Wards
    if (districtId) {
      try {
        const res = await axios.get(
          `https://esgoo.net/api-tinhthanh/3/${districtId}.htm`
        );
        if (res.data.error === 0) setWards(res.data.data);
      } catch (e) {
        console.error(e);
      }
    }
  };

  const handleWardChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const wardId = e.target.value;

    setSelectedWardId(wardId);

    const wardName = wards.find((w) => w.id === wardId)?.name || "";
    setValue("wardName", wardName, { shouldValidate: true });
  };

  const handleAddCoupon = async () => {
    if (!couponInput.trim()) return;
    const code = couponInput.trim().toUpperCase();

    // Check trùng mã
    if (appliedCoupons.find((c) => c.code === code)) {
      return toast.warning("Mã này đã được áp dụng rồi!");
    }

    try {
      const coupon = await couponService.validateCode(code);
      const minOrder = coupon.minOrderValue || 0;

      // Check điều kiện Min Order
      if (totalPrice < minOrder) {
        toast.warning(
          `Đơn hàng cần tối thiểu ${minOrder.toLocaleString()}đ để dùng mã này.`
        );
        return;
      }

      setAppliedCoupons((prev) => [...prev, coupon]);
      setCouponInput("");
      toast.success("Áp dụng mã thành công!");
    } catch (err: unknown) {
      toast.error(getApiErrorMessage(err, "Mã không hợp lệ"));
    }
  };

  const handleRemoveCoupon = (code: string) => {
    setAppliedCoupons((prev) => prev.filter((c) => c.code !== code));
  };

  const onPlaceOrder: SubmitHandler<CheckoutFormData> = async (data) => {
    setIsProcessing(true);
    try {
      // Tính toán tổng tiền cuối cùng
      const finalTotal = totalPrice + shippingFee - totalDiscount;

      // Validate địa chỉ lần cuối (vì select option có thể chưa chọn)
      if (!data.cityName || !data.districtName || !data.wardName) {
        toast.error("Vui lòng chọn đầy đủ Tỉnh/Thành, Quận/Huyện, Phường/Xã");
        setIsProcessing(false);
        return;
      }

      // Lọc lại coupon hợp lệ tại thời điểm submit
      const validCouponCodes = appliedCoupons
        .filter((c) => totalPrice >= (c.minOrderValue || 0))
        .map((c) => c.code);

      const method =
        finalTotal <= 0
          ? "COD"
          : paymentMethod === "banking"
          ? "BANK_TRANSFER"
          : "COD";

      const orderPayload = {
        customerInfo: {
          name: data.fullName,
          phone: data.phone,
          note: data.note,
          address: {
            street: data.street,
            ward: data.wardName,
            district: data.districtName,
            city: data.cityName,
          },
        },
        items: cart.map((item) => ({
          productId: item.id,
          quantity: Number(item.quantity),
        })),
        paymentMethod: method,
        couponCodes: validCouponCodes,
      };

      // Gọi API tạo đơn
      const res = await orderService.createOrder(orderPayload);

      if (finalTotal <= 0) {
        // TRƯỜNG HỢP: 0 ĐỒNG -> THÀNH CÔNG LUÔN
        clearCart();
        toast.success("Đơn hàng 0đ đã được xác nhận!");
        setIsSuccess(true);
        router.push(`/thank-you?orderId=${res._id}`);
      } else if (paymentMethod === "banking") {
        setCurrentOrder(res);
        setShowPaymentModal(true);
      } else {
        clearCart();
        toast.success("Đặt hàng thành công!");
        router.push(`/thank-you?orderId=${res._id}`);
      }
    } catch (error: unknown) {
      console.error("Lỗi đặt hàng:", error);
      toast.error(getApiErrorMessage(error, "Đặt hàng thất bại, vui lòng thử lại"));
    } finally {
      setIsProcessing(false);
    }
  };

  const handleCloseModal = () => {
    setShowPaymentModal(false);
    toast.info(
      "Bạn đã hủy thanh toán QR. Vui lòng thử lại hoặc chọn phương thức khác."
    );
  };

  // Tránh render khi chưa có dữ liệu giỏ hàng
  if (cart.length === 0 && !showPaymentModal) return null;

  return (
    <div className="min-h-screen bg-gray-50 py-10 font-sans text-slate-800">
      {/* 1. Modal Thanh Toán QR */}
      {showPaymentModal && currentOrder && (
        <BankTransferModal
          order={currentOrder}
          onClose={handleCloseModal}
          onSuccess={() => {
            clearCart();
            setIsSuccess(true);
          }}
        />
      )}

      <div className="container mx-auto px-4 max-w-6xl">
        <h1 className="text-3xl font-bold mb-8 text-slate-900">Thanh toán</h1>

        <form
          onSubmit={handleSubmit(onPlaceOrder)}
          className="flex flex-col lg:flex-row gap-8"
        >
          {/* === CỘT TRÁI: THÔNG TIN & THANH TOÁN === */}
          <div className="lg:w-2/3 space-y-6 animate-fade-up">
            {/* Box 1: Địa chỉ giao hàng */}
            <div className="bg-white p-6 rounded-2xl shadow-sm border border-gray-100">
              <h2 className="text-xl font-bold mb-4 flex items-center gap-2">
                <MapPin className="text-green-600" /> Thông tin giao hàng
              </h2>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* Input Họ tên */}
                <div>
                  <label className="block text-sm font-medium mb-1">
                    Họ và tên <span className="text-red-500">*</span>
                  </label>
                  <div className="relative">
                    <User className="absolute top-3 left-3 w-4 h-4 text-gray-400" />
                    <input
                      {...register("fullName", {
                        required: "Vui lòng nhập họ tên",
                      })}
                      className="w-full pl-10 pr-4 py-2 border rounded-lg focus:ring-2 focus:ring-green-500 outline-none"
                      placeholder="Nguyễn Văn A"
                    />
                  </div>
                  {errors.fullName && (
                    <span className="text-xs text-red-500">
                      {errors.fullName.message}
                    </span>
                  )}
                </div>

                {/* Input SĐT */}
                <div>
                  <label className="block text-sm font-medium mb-1">
                    Số điện thoại <span className="text-red-500">*</span>
                  </label>
                  <div className="relative">
                    <Phone className="absolute top-3 left-3 w-4 h-4 text-gray-400" />
                    <input
                      {...register("phone", {
                        required: "Vui lòng nhập SĐT",
                        pattern: {
                          value: /^[0-9]{10}$/,
                          message: "SĐT không hợp lệ",
                        },
                      })}
                      className="w-full pl-10 pr-4 py-2 border rounded-lg focus:ring-2 focus:ring-green-500 outline-none"
                      placeholder="0912..."
                    />
                  </div>
                  {errors.phone && (
                    <span className="text-xs text-red-500">
                      {errors.phone.message}
                    </span>
                  )}
                </div>

                {/* Province */}
                <div>
                  <label className="block text-sm font-medium mb-1">
                    Tỉnh / Thành phố <span className="text-red-500">*</span>
                  </label>
                  <select
                    className="w-full px-3 py-2 border rounded-lg bg-white"
                    onChange={handleProvinceChange}
                    value={selectedProvinceId}
                  >
                    <option value="">-- Chọn Tỉnh/Thành --</option>
                    {provinces.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                  <input
                    type="hidden"
                    {...register("cityName", { required: true })}
                  />
                </div>

                {/* District */}
                <div>
                  <label className="block text-sm font-medium mb-1">
                    Quận / Huyện <span className="text-red-500">*</span>
                  </label>
                  <select
                    className="w-full px-3 py-2 border rounded-lg bg-white disabled:bg-gray-100"
                    onChange={handleDistrictChange}
                    disabled={!selectedProvinceId}
                    value={selectedDistrictId}
                  >
                    <option value="">-- Chọn Quận/Huyện --</option>
                    {districts.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                  </select>
                  <input
                    type="hidden"
                    {...register("districtName", { required: true })}
                  />
                </div>

                {/* Ward */}
                <div>
                  <label className="block text-sm font-medium mb-1">
                    Phường / Xã <span className="text-red-500">*</span>
                  </label>
                  <select
                    className="w-full px-3 py-2 border rounded-lg bg-white disabled:bg-gray-100"
                    onChange={handleWardChange}
                    disabled={!selectedDistrictId}
                    value={selectedWardId}
                  >
                    <option value="">-- Chọn Phường/Xã --</option>
                    {wards.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.name}
                      </option>
                    ))}
                  </select>
                  <input
                    type="hidden"
                    {...register("wardName", { required: true })}
                  />
                </div>

                {/* Street */}
                <div>
                  <label className="block text-sm font-medium mb-1">
                    Số nhà, Tên đường <span className="text-red-500">*</span>
                  </label>
                  <input
                    {...register("street", {
                      required: "Vui lòng nhập số nhà/đường",
                    })}
                    className="w-full px-4 py-2 border rounded-lg focus:ring-2 focus:ring-green-500 outline-none"
                    placeholder="VD: 123 Đường Nguyễn Huệ"
                  />
                  {errors.street && (
                    <span className="text-xs text-red-500">
                      {errors.street.message}
                    </span>
                  )}
                </div>

                {/* Input Ghi chú */}
                <div className="md:col-span-2">
                  <label className="block text-sm font-medium mb-1">
                    Ghi chú (Tùy chọn)
                  </label>
                  <textarea
                    {...register("note")}
                    rows={2}
                    className="w-full px-4 py-2 border rounded-lg focus:ring-2 focus:ring-green-500 outline-none"
                    placeholder="Giao giờ hành chính, gọi trước khi giao..."
                  ></textarea>
                </div>
              </div>
            </div>

            {/* Box 2: Phương thức thanh toán */}
            <div className="bg-white p-6 rounded-2xl shadow-sm border border-gray-100 animate-fade-up">
              <h2 className="text-xl font-bold mb-4 flex items-center gap-2">
                <CreditCard className="text-green-600" /> Phương thức thanh toán
              </h2>
              <div className="space-y-3">
                {/* Option COD */}
                <label
                  className={`flex items-center gap-4 p-4 border rounded-xl cursor-pointer transition transform hover:scale-[1.01] ${
                    paymentMethod === "cod"
                      ? "border-green-600 bg-green-50"
                      : "border-gray-200"
                  }`}
                >
                  <input
                    type="radio"
                    name="payment"
                    value="cod"
                    checked={paymentMethod === "cod"}
                    onChange={() => setPaymentMethod("cod")}
                    className="w-5 h-5 accent-green-600"
                  />
                  <div className="flex-1">
                    <div className="font-bold flex items-center gap-2">
                      <Truck size={18} /> Thanh toán khi nhận hàng (COD)
                    </div>
                    <div className="text-sm text-gray-500">
                      Bạn chỉ phải thanh toán khi đã nhận được hàng.
                    </div>
                  </div>
                </label>

                {/* Option Banking */}
                <label
                  className={`flex items-center gap-4 p-4 border rounded-xl cursor-pointer transition transform hover:scale-[1.01] ${
                    paymentMethod === "banking"
                      ? "border-green-600 bg-green-50"
                      : "border-gray-200"
                  }`}
                >
                  <input
                    type="radio"
                    name="payment"
                    value="banking"
                    checked={paymentMethod === "banking"}
                    onChange={() => setPaymentMethod("banking")}
                    className="w-5 h-5 accent-green-600"
                  />
                  <div className="flex-1">
                    <div className="font-bold flex items-center gap-2">
                      <CreditCard size={18} /> Chuyển khoản ngân hàng (QR Code)
                    </div>
                    <div className="text-sm text-gray-500">
                      Quét mã QR để thanh toán nhanh chóng và an toàn.
                    </div>
                  </div>
                </label>
              </div>
            </div>
          </div>

          <CheckoutOrderSummary
            cart={cart}
            totalPrice={totalPrice}
            shippingFee={shippingFee}
            freeShipThreshold={FREE_SHIP_THRESHOLD}
            couponInput={couponInput}
            setCouponInput={setCouponInput}
            handleAddCoupon={handleAddCoupon}
            appliedCoupons={appliedCoupons}
            handleRemoveCoupon={handleRemoveCoupon}
            totalDiscount={totalDiscount}
            isProcessing={isProcessing}
          />
        </form>

        {/* Danh sách Coupon */}
        <CouponList />
      </div>
    </div>
  );
}
