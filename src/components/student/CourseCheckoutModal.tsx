import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, CreditCard, Lock, ShieldCheck, Smartphone, Landmark, X } from 'lucide-react';
import { CoursePricingResolution, formatInr } from '../../lib/coursePricing';
import {
  createCoursePaymentOrder,
  CreatePaymentOrderResponse,
  markPaymentOrderFailed,
  verifyCoursePayment,
} from '../../services/firestoreService';

interface RazorpayHandlerResponse {
  razorpay_payment_id: string;
  razorpay_order_id: string;
  razorpay_signature: string;
}

interface RazorpayOptions {
  key: string;
  amount: number;
  currency: string;
  name: string;
  description: string;
  order_id: string;
  prefill?: { name?: string; email?: string };
  handler: (response: RazorpayHandlerResponse) => void;
  modal?: { ondismiss?: () => void };
}

declare global {
  interface Window {
    Razorpay?: new (options: RazorpayOptions) => { open: () => void };
  }
}

async function loadRazorpayScript(): Promise<boolean> {
  if (typeof window === 'undefined') return false;
  if (window.Razorpay) return true;
  return new Promise((resolve) => {
    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.async = true;
    script.onload = () => resolve(Boolean(window.Razorpay));
    script.onerror = () => resolve(false);
    document.body.appendChild(script);
  });
}

interface CourseCheckoutModalProps {
  course: { id: string; title: string; summary?: string };
  pricing: CoursePricingResolution;
  onClose: () => void;
  onSuccess: (courseId: string) => void;
}

export function CourseCheckoutModal({
  course,
  pricing,
  onClose,
  onSuccess,
}: CourseCheckoutModalProps) {
  const [initializing, setInitializing] = useState(true);
  const [verifying, setVerifying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [orderData, setOrderData] = useState<CreatePaymentOrderResponse | null>(null);
  const [paymentMethod, setPaymentMethod] = useState<'upi' | 'card' | 'netbanking'>('upi');
  const [payerReference, setPayerReference] = useState('');

  useEffect(() => {
    let active = true;
    const initOrder = async () => {
      setInitializing(true);
      setError(null);
      try {
        const res = await createCoursePaymentOrder(course.id);
        if (active) setOrderData(res);
      } catch (err) {
        if (active) {
          setError(err instanceof Error ? err.message : 'Unable to initialize payment order.');
        }
      } finally {
        if (active) setInitializing(false);
      }
    };
    void initOrder();
    return () => {
      active = false;
    };
  }, [course.id]);

  const handleCancelOrder = async () => {
    if (orderData?.order.id && !verifying) {
      await markPaymentOrderFailed(orderData.order.id, 'Checkout dismissed by user.').catch(
        () => {}
      );
    }
    onClose();
  };

  const handleRazorpayLaunch = async () => {
    if (!orderData || orderData.checkoutConfig.provider !== 'razorpay') return;
    setError(null);
    const loaded = await loadRazorpayScript();
    if (!loaded || !window.Razorpay) {
      setError('Unable to load Razorpay Checkout script. Check your network connection.');
      return;
    }
    const cfg = orderData.checkoutConfig;
    const rzp = new window.Razorpay({
      key: cfg.keyId,
      amount: cfg.amountPaise,
      currency: cfg.currency,
      name: 'UK Prep LMS',
      description: course.title,
      order_id: cfg.razorpayOrderId,
      prefill: cfg.prefill,
      handler: async (response) => {
        setVerifying(true);
        setError(null);
        try {
          await verifyCoursePayment({
            orderId: orderData.order.id,
            razorpay_order_id: response.razorpay_order_id,
            razorpay_payment_id: response.razorpay_payment_id,
            razorpay_signature: response.razorpay_signature,
          });
          onSuccess(course.id);
        } catch (err) {
          setError(err instanceof Error ? err.message : 'Payment verification failed.');
        } finally {
          setVerifying(false);
        }
      },
      modal: {
        ondismiss: () => {
          void markPaymentOrderFailed(
            orderData.order.id,
            'Razorpay checkout dismissed before payment completion.'
          ).catch(() => {});
        },
      },
    });
    rzp.open();
  };

  const handleServerCheckoutSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!orderData || orderData.checkoutConfig.provider !== 'ukprep_checkout' || verifying) return;
    const trimmedRef = payerReference.trim();
    if (trimmedRef.length < 6) {
      setError('Enter a valid UPI ID or 6+ character transaction reference.');
      return;
    }
    setVerifying(true);
    setError(null);
    try {
      await verifyCoursePayment({
        orderId: orderData.order.id,
        verificationToken: orderData.checkoutConfig.verificationToken,
        paymentMethod,
        payerReference: trimmedRef,
      });
      onSuccess(course.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Server payment verification failed.');
    } finally {
      setVerifying(false);
    }
  };

  const displayAmount = orderData ? orderData.order.amountInr : pricing.payableInr;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="checkout-modal-title"
    >
      <div className="w-full max-w-lg rounded-2xl border border-edge bg-panel p-6 shadow-2xl space-y-5">
        <div className="flex items-start justify-between gap-4 border-b border-edge pb-4">
          <div>
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-amber-400">
              <ShieldCheck className="w-4 h-4" />
              <span>Verified Batch Checkout</span>
            </div>
            <h2 id="checkout-modal-title" className="mt-1 text-lg font-bold text-ink">
              {course.title}
            </h2>
          </div>
          <button
            type="button"
            onClick={() => void handleCancelOrder()}
            aria-label="Close checkout"
            className="rounded-lg p-1.5 text-ink-muted hover:bg-subtle hover:text-ink"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Server-calculated price summary */}
        <div className="rounded-xl border border-edge bg-field p-4 space-y-2 text-xs">
          <div className="flex items-center justify-between text-ink-muted">
            <span>Batch Access</span>
            <span className="font-medium text-ink">{pricing.tierLabel}</span>
          </div>
          {pricing.hasDiscount && (
            <div className="flex items-center justify-between text-ink-muted">
              <span>Standard Fee</span>
              <span className="line-through font-mono">{formatInr(pricing.priceInr)}</span>
            </div>
          )}
          <div className="flex items-center justify-between border-t border-edge pt-2 text-sm font-bold text-ink">
            <span>Payable Total (Server Verified)</span>
            <span className="font-mono text-base text-amber-400">{formatInr(displayAmount)}</span>
          </div>
          {orderData?.order.id && (
            <div className="flex items-center justify-between text-[11px] font-mono text-ink-faint">
              <span>Order ID</span>
              <span>{orderData.order.id}</span>
            </div>
          )}
        </div>

        {error && (
          <div
            role="alert"
            className="rounded-lg border border-red-500/40 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-400"
          >
            {error}
          </div>
        )}

        {initializing ? (
          <div className="py-6 text-center text-xs text-ink-muted">
            Creating server-verified payment order...
          </div>
        ) : !orderData ? (
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-edge-strong bg-field px-4 py-2 text-xs font-medium text-ink"
            >
              Close
            </button>
          </div>
        ) : orderData.checkoutConfig.provider === 'razorpay' ? (
          <div className="space-y-4">
            <p className="text-xs text-ink-muted leading-relaxed">
              Proceed via Razorpay Gateway. Enrollment is activated only after server-side signature and payment capture verification.
            </p>
            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                disabled={verifying}
                onClick={() => void handleCancelOrder()}
                className="rounded-lg border border-edge-strong bg-field px-4 py-2 text-xs font-medium text-ink-muted hover:text-ink"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={verifying}
                onClick={() => void handleRazorpayLaunch()}
                className="inline-flex items-center gap-2 rounded-lg bg-accent px-5 py-2.5 text-xs font-bold text-accent-ink hover:bg-accent-hover disabled:opacity-60"
              >
                <CreditCard className="w-4 h-4" />
                <span>{verifying ? 'Verifying Payment...' : `Pay ${formatInr(displayAmount)}`}</span>
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={(e) => void handleServerCheckoutSubmit(e)} className="space-y-4">
            <div>
              <span className="block text-xs font-medium text-ink-muted mb-2">
                Select Payment Method
              </span>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    { id: 'upi', label: 'UPI', Icon: Smartphone },
                    { id: 'card', label: 'Card', Icon: CreditCard },
                    { id: 'netbanking', label: 'NetBanking', Icon: Landmark },
                  ] as const
                ).map(({ id, label, Icon }) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setPaymentMethod(id)}
                    className={`flex items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold transition-colors ${
                      paymentMethod === id
                        ? 'border-amber-400 bg-amber-400/15 text-amber-300'
                        : 'border-edge-strong bg-field text-ink-muted hover:text-ink'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{label}</span>
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label
                htmlFor="checkout-payer-ref"
                className="block text-xs font-medium text-ink-muted mb-1"
              >
                {paymentMethod === 'upi'
                  ? 'UPI ID / Transaction Reference *'
                  : paymentMethod === 'card'
                    ? 'Card Last-4 & Auth Reference *'
                    : 'Bank Transaction Reference *'}
              </label>
              <input
                id="checkout-payer-ref"
                type="text"
                required
                minLength={6}
                maxLength={80}
                value={payerReference}
                onChange={(e) => setPayerReference(e.target.value)}
                placeholder={
                  paymentMethod === 'upi'
                    ? 'e.g. aspirant@okaxis or UTR412890'
                    : 'e.g. TXN-98451234'
                }
                className="w-full rounded-lg border border-edge-strong bg-field px-3.5 py-2.5 text-sm text-ink placeholder:text-ink-faint focus:outline-none focus:ring-2 focus:ring-accent"
              />
              <p className="mt-1.5 text-[11px] text-ink-faint">
                Access is granted strictly after backend cryptographic order token verification.
              </p>
            </div>

            <div className="flex items-center justify-end gap-2.5 border-t border-edge pt-4">
              <button
                type="button"
                disabled={verifying}
                onClick={() => void handleCancelOrder()}
                className="rounded-lg border border-edge-strong bg-field px-4 py-2 text-xs font-medium text-ink-muted hover:text-ink"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={verifying}
                className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-5 py-2.5 text-xs font-bold text-accent-ink hover:bg-accent-hover disabled:opacity-60"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>
                  {verifying ? 'Verifying on Server...' : `Confirm & Pay ${formatInr(displayAmount)}`}
                </span>
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

interface CourseLockPaywallCardProps {
  course?: { id: string; title: string; summary?: string } | null;
  pricing?: CoursePricingResolution | null;
  isRevoked?: boolean;
  enrollingFree?: boolean;
  onEnrollFree?: () => void;
  onBuyNow?: () => void;
  backHref?: string;
  backLabel?: string;
  contextDescription?: string;
}

export function CourseLockPaywallCard({
  course,
  pricing,
  isRevoked = false,
  enrollingFree = false,
  onEnrollFree,
  onBuyNow,
  backHref = '/student/courses',
  backLabel = 'Browse Course Catalogue',
  contextDescription,
}: CourseLockPaywallCardProps) {
  const isFree = Boolean(pricing?.isFree) && !isRevoked;

  return (
    <div className="rounded-2xl border border-amber-400/50 bg-panel p-6 sm:p-8 shadow-sm max-w-2xl space-y-5">
      <div className="flex items-start gap-3.5">
        <div className="rounded-xl border border-amber-400/40 bg-amber-400/10 p-3 text-amber-400 shrink-0">
          <Lock className="w-5 h-5" />
        </div>
        <div className="space-y-1">
          <div className="text-xs font-semibold uppercase tracking-wider text-amber-400">
            {isRevoked ? 'Batch Access Revoked' : isFree ? 'Free Batch Enrollment Required' : 'Paid Batch Locked'}
          </div>
          <h2 className="text-xl font-bold text-ink">
            {course?.title || 'Course Enrollment Required'}
          </h2>
          <p className="text-sm text-ink-muted leading-relaxed">
            {isRevoked
              ? 'Your access to this batch has been revoked by an administrator. Please contact UK Prep support if you need access restored.'
              : contextDescription ||
                (isFree
                  ? 'This free foundation batch requires quick one-click enrollment to save your topic progress, bookmarks, and assessments.'
                  : 'Notes, topic MCQs, verified PYQs, and timed mock tests in this batch require verified enrollment or purchase.')}
          </p>
        </div>
      </div>

      {pricing && !isRevoked && (
        <div className="rounded-xl border border-edge bg-field px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="text-[11px] uppercase tracking-wider text-ink-faint">Batch Fee</div>
            <div className="flex items-baseline gap-2 mt-0.5">
              <span className="text-lg font-bold font-mono text-ink">
                {pricing.isFree ? 'FREE' : formatInr(pricing.payableInr)}
              </span>
              {pricing.hasDiscount && (
                <>
                  <span className="text-xs line-through font-mono text-ink-faint">
                    {formatInr(pricing.priceInr)}
                  </span>
                  <span className="text-xs font-semibold text-emerald-400">
                    {pricing.discountPercent}% OFF
                  </span>
                </>
              )}
            </div>
          </div>
          <span className="text-xs text-ink-muted">{pricing.tierLabel}</span>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3">
        {!isRevoked && isFree && onEnrollFree && (
          <button
            type="button"
            disabled={enrollingFree}
            onClick={onEnrollFree}
            className="rounded-lg bg-accent px-5 py-2.5 text-xs sm:text-sm font-bold text-accent-ink hover:bg-accent-hover disabled:opacity-60 transition-colors"
          >
            {enrollingFree ? 'Enrolling...' : 'Enroll Free'}
          </button>
        )}
        {!isRevoked && !isFree && onBuyNow && pricing && (
          <button
            type="button"
            onClick={onBuyNow}
            className="rounded-lg bg-accent px-5 py-2.5 text-xs sm:text-sm font-bold text-accent-ink hover:bg-accent-hover transition-colors"
          >
            Buy Now · {formatInr(pricing.payableInr)}
          </button>
        )}
        {course && (
          <Link
            to={`/student/courses/${encodeURIComponent(course.id)}`}
            className="rounded-lg border border-edge-strong bg-field px-4 py-2.5 text-xs font-semibold text-ink hover:border-amber-400 transition-colors"
          >
            View Course Syllabus &amp; Overview
          </Link>
        )}
        <Link
          to={backHref}
          className="text-xs font-medium text-ink-muted hover:text-ink hover:underline"
        >
          {backLabel}
        </Link>
      </div>
    </div>
  );
}
