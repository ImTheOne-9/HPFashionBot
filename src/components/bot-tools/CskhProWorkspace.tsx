import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  ClipboardCopy,
  Clock,
  ExternalLink,
  Headset,
  MessageSquare,
  Package,
  Plus,
  RefreshCw,
  RotateCcw,
  Ruler,
  Search,
  Send,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Shirt,
  Sparkles,
  Star,
  Trash2,
  Truck,
} from "lucide-react";
import { BotAvatar } from "@/components/Avatar";
import {
  appendTpbvskDisclaimer,
  createDefaultCskhStudioState,
  CSKH_MEMORY_PATH,
  detectCskhBotContext,
  detectCustomerInquiryPriority,
  formatTicketTimestamp,
  parseCskhMemoryDoc,
  readLocalCskhStudioState,
  scanCskhMessageGuardrails,
  serializeCskhMemoryDoc,
  sortTicketsForDisplay,
  writeLocalCskhStudioState,
  type CskhBadReviewItem,
  type CskhIndustry,
  type CskhQuickReplyTemplate,
  type CskhReviewStatus,
  type CskhShiftSlaConfig,
  type CskhStudioState,
  type CskhTicketCategory,
  type CskhTicketItem,
  type CskhTicketPriority,
  type CskhTicketStatus,
} from "@/lib/cskh-engine";
import { cn } from "@/lib/cn";
import { api, useStore, type Bot } from "@/state/store";

type CskhTab = "triage" | "guardrail" | "playbook";
type TicketFilter = "all" | "p0" | "p1" | "open" | "resolved";

const fieldCls =
  "h-9 w-full rounded-lg border border-hairline/60 bg-inset px-2.5 text-[13px] text-ink outline-none transition-colors focus:border-accent";

const FASHION_CATEGORY_OPTIONS: Array<{ id: CskhTicketCategory; label: string }> = [
  { id: "allergy_or_medical_p0", label: "🚨 Lỗi sản phẩm nặng / Phản ánh gay gắt (P0)" },
  { id: "off_platform_or_crisis_p0", label: "🚨 Đòi hoàn ngoài sàn / Dọa phốt (P0)" },
  { id: "packaging_damage_p1", label: "🟠 Nhầm size / Nhầm màu / Lỗi may / Thiếu món (P1)" },
  { id: "sensitive_group_p1", label: "🟠 Đổi size / Giao gấp / Chỉnh đơn (P1)" },
  { id: "legal_doc_p1", label: "🟠 Hỏi chất liệu / Bảng size / Hóa đơn (P1)" },
  { id: "consult_p2", label: "🟢 Tư vấn size / Hỏi mẫu & hàng về (P2)" },
];

const HEALTH_CATEGORY_OPTIONS: Array<{ id: CskhTicketCategory; label: string }> = [
  { id: "allergy_or_medical_p0", label: "🚨 Kích ứng da / Phản ứng sức khỏe (P0)" },
  { id: "off_platform_or_crisis_p0", label: "🚨 Đòi hoàn ngoài sàn / Dọa phốt (P0)" },
  { id: "packaging_damage_p1", label: "🟠 Vỡ / Rò rỉ / Rách seal / Sai món (P1)" },
  { id: "sensitive_group_p1", label: "🟠 Bầu / Bệnh nền / Thuốc kê đơn (P1)" },
  { id: "legal_doc_p1", label: "🟠 Xin phiếu công bố / Tem phụ (P1)" },
  { id: "consult_p2", label: "🟢 Tư vấn sản phẩm / Combo / HDSD (P2)" },
];

function categoryOptionsFor(industry: CskhIndustry) {
  return industry === "cosmetics" || industry === "tpbvsk"
    ? HEALTH_CATEGORY_OPTIONS
    : FASHION_CATEGORY_OPTIONS;
}

function safeHttpUrl(raw?: string): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!/^https?:\/\//i.test(trimmed)) return null;
  try {
    return new URL(trimmed).href;
  } catch {
    return null;
  }
}

function hasRealOrderCode(code?: string | null): boolean {
  const norm = String(code ?? "").trim().toUpperCase();
  return Boolean(norm && norm !== "CHƯA CÓ MÃ ĐƠN" && norm !== "CHƯA RÕ ĐƠN" && norm !== "-");
}

const TICKET_STATUS_OPTIONS: Array<{ id: CskhTicketStatus; label: string }> = [
  { id: "open", label: "Đang mở · Cần xử lý" },
  { id: "waiting_customer", label: "Đã hỏi · Chờ khách gửi ảnh/mã đơn" },
  { id: "resolved", label: "Đã xử lý xong" },
];

const REVIEW_STATUS_OPTIONS: Array<{ id: CskhReviewStatus; label: string }> = [
  { id: "pending_3b", label: "Chờ hoàn tất 3B" },
  { id: "replied_3b", label: "Đã nhắn riêng + Đáp công khai" },
];

const PRIORITY_BADGE: Record<CskhTicketPriority, string> = {
  P0: "border-danger/60 bg-danger/15 text-danger font-semibold",
  P1: "border-warning/50 bg-warning/15 text-warning font-semibold",
  P2: "border-success/40 bg-success/15 text-success font-semibold",
};

function parseNum(raw: string, fallback = 0): number {
  const cleaned = raw.replace(/[^\d.-]/g, "");
  if (!cleaned) return fallback;
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? Math.max(0, parsed) : fallback;
}

function KpiCard({
  label,
  value,
  hint,
  tone = "ink",
}: {
  label: string;
  value: string;
  hint: string;
  tone?: "ink" | "success" | "warning" | "danger";
}) {
  return (
    <div className="rounded-xl border border-hairline/50 bg-card px-3.5 py-3">
      <div className="text-[11px] font-medium tracking-wide text-ink-secondary uppercase">{label}</div>
      <div
        className={cn(
          "mt-1 font-mono text-[19px] font-bold tabular-nums",
          tone === "success" && "text-success",
          tone === "warning" && "text-warning",
          tone === "danger" && "text-danger",
          tone === "ink" && "text-ink",
        )}
      >
        {value}
      </div>
      <div className="mt-0.5 truncate text-[11.5px] text-ink-tertiary">{hint}</div>
    </div>
  );
}

export function CskhProWorkspace({
  bot,
  onSwitchToChat,
  onSendToChat,
}: {
  bot: Bot;
  onSwitchToChat: () => void;
  onSendToChat: (prompt: string) => void;
}) {
  const { dispatch } = useStore();
  const botMeta = useMemo(
    () => ({ name: bot.name, title: bot.title, soul: bot.soul }),
    [bot.name, bot.soul, bot.title],
  );
  const ctx = useMemo(() => detectCskhBotContext(botMeta), [botMeta]);

  const [view, setView] = useState<CskhTab>("triage");
  const [studio, setStudio] = useState<CskhStudioState>(() =>
    readLocalCskhStudioState(bot.id, botMeta),
  );
  const [ticketFilter, setTicketFilter] = useState<TicketFilter>("open");
  const [searchQuery, setSearchQuery] = useState("");
  const [checkerDraft, setCheckerDraft] = useState("");
  const [addingTicket, setAddingTicket] = useState(false);
  const [addingReview, setAddingReview] = useState(false);
  const [addingTemplate, setAddingTemplate] = useState(false);

  const [newTicket, setNewTicket] = useState({
    orderCode: "",
    customerName: "",
    priority: "P2" as CskhTicketPriority,
    category: "consult_p2" as CskhTicketCategory,
    productCode: "",
    productName: "",
    productVariant: "",
    stockSizeNote: "",
    customerMessage: "",
    safeDraftReply: "",
  });

  const [newReview, setNewReview] = useState({
    orderCode: "",
    skuName: "",
    stars: 1 as 1 | 2 | 3,
    customerComment: "",
    publicReplyDraft: "",
  });

  const [newTemplate, setNewTemplate] = useState({
    title: "",
    scenario: "",
    content: "",
  });

  const [toast, setToast] = useState("");
  const saveTimerRef = useRef<number | null>(null);
  const pendingSaveRef = useRef<{
    botId: string;
    botName: string;
    botMeta: { name?: string; title?: string; soul?: string };
    state: CskhStudioState;
  } | null>(null);

  const flashToast = useCallback((message: string) => {
    setToast(message);
    window.setTimeout(() => setToast((cur) => (cur === message ? "" : cur)), 3400);
  }, []);

  const putServerMemory = useCallback(
    (
      targetBotId: string,
      targetBotName: string,
      targetMeta: { name?: string; title?: string; soul?: string },
      stateToSave: CskhStudioState,
    ) =>
      api(`/api/bots/${encodeURIComponent(targetBotId)}/memory/file`, {
        method: "PUT",
        body: JSON.stringify({
          path: CSKH_MEMORY_PATH,
          text: serializeCskhMemoryDoc(targetBotName, stateToSave, targetMeta),
        }),
        background: true,
      }).catch(() => {}),
    [],
  );

  const flushPendingSave = useCallback(() => {
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    const pending = pendingSaveRef.current;
    if (!pending) return Promise.resolve();
    pendingSaveRef.current = null;
    return putServerMemory(pending.botId, pending.botName, pending.botMeta, pending.state);
  }, [putServerMemory]);

  const syncToServerMemory = useCallback(
    (nextState: CskhStudioState, immediate = false) => {
      writeLocalCskhStudioState(bot.id, nextState);
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
      if (immediate) {
        pendingSaveRef.current = null;
        return putServerMemory(bot.id, bot.name, botMeta, nextState);
      }
      pendingSaveRef.current = {
        botId: bot.id,
        botName: bot.name,
        botMeta,
        state: nextState,
      };
      saveTimerRef.current = window.setTimeout(() => {
        saveTimerRef.current = null;
        pendingSaveRef.current = null;
        void putServerMemory(bot.id, bot.name, botMeta, nextState);
      }, 400);
      return Promise.resolve();
    },
    [bot.id, bot.name, botMeta, putServerMemory],
  );

  const dispatchPromptWithFlush = useCallback(
    (prompt: string, nextStateOverride?: CskhStudioState) => {
      if (nextStateOverride) {
        setStudio(nextStateOverride);
        void syncToServerMemory(nextStateOverride, true);
      } else {
        void flushPendingSave();
      }
      onSendToChat(prompt);
    },
    [flushPendingSave, onSendToChat, syncToServerMemory],
  );

  const handleSwitchToChatSafe = useCallback(() => {
    void flushPendingSave();
    onSwitchToChat();
  }, [flushPendingSave, onSwitchToChat]);

  const fetchFromServerMemory = useCallback(
    async (notify = false) => {
      try {
        const doc = await api<{ text?: string }>(
          `/api/bots/${encodeURIComponent(bot.id)}/memory/file?path=${encodeURIComponent(CSKH_MEMORY_PATH)}`,
          { background: true },
        );
        if (doc?.text) {
          const parsed = parseCskhMemoryDoc(doc.text, botMeta);
          if (parsed) {
            setStudio(parsed);
            writeLocalCskhStudioState(bot.id, parsed);
            if (notify) flashToast("Đã đồng bộ ca trực CSKH, đánh giá & mẫu câu mới nhất từ máy chủ.");
            return;
          }
        }
      } catch {
        if (notify) flashToast("Đang dùng dữ liệu lưu cục bộ trên trình duyệt.");
      }
    },
    [bot.id, botMeta, flashToast],
  );

  useEffect(() => {
    setStudio(readLocalCskhStudioState(bot.id, botMeta));
    setTicketFilter("open");
    setSearchQuery("");
    setCheckerDraft("");
    void fetchFromServerMemory(false);
    return () => {
      void flushPendingSave();
    };
  }, [bot.id, botMeta, fetchFromServerMemory, flushPendingSave]);

  const updateStudio = (updater: (prev: CskhStudioState) => CskhStudioState) => {
    setStudio((prev) => {
      const next = updater(prev);
      void syncToServerMemory(next, false);
      return next;
    });
  };

  const patchSla = (patch: Partial<CskhShiftSlaConfig>) => {
    updateStudio((prev) => ({
      ...prev,
      sla: { ...prev.sla, ...patch },
    }));
  };

  const openP0Tickets = useMemo(
    () => studio.tickets.filter((t) => t.priority === "P0" && t.status !== "resolved"),
    [studio.tickets],
  );
  const openP1Tickets = useMemo(
    () => studio.tickets.filter((t) => t.priority === "P1" && t.status !== "resolved"),
    [studio.tickets],
  );
  const pending3bReviews = useMemo(
    () => studio.reviews.filter((r) => r.status === "pending_3b"),
    [studio.reviews],
  );
  const hasDemoTickets = useMemo(() => studio.tickets.some((t) => t.demo), [studio.tickets]);
  const hasDemoReviews = useMemo(() => studio.reviews.some((r) => r.demo), [studio.reviews]);

  const categoryOptions = useMemo(() => categoryOptionsFor(ctx.industry), [ctx.industry]);

  const openTicketsCount = useMemo(
    () => studio.tickets.filter((t) => t.status !== "resolved").length,
    [studio.tickets],
  );
  const resolvedTicketsCount = useMemo(
    () => studio.tickets.filter((t) => t.status === "resolved").length,
    [studio.tickets],
  );
  const effectiveChatPct =
    studio.sla.currentChatResponsePct ?? studio.sla.lastKnownChatResponsePct ?? null;
  const effectiveSlaTarget =
    ctx.platform === "shopee" && studio.sla.slaTargetPct === 95
      ? ctx.defaultSlaTargetPct
      : studio.sla.slaTargetPct;
  const slaBelowTarget =
    effectiveChatPct !== null && effectiveChatPct < effectiveSlaTarget;

  const filteredTickets = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const matched = studio.tickets.filter((t) => {
      if (ticketFilter === "p0" && (t.priority !== "P0" || t.status === "resolved")) return false;
      if (ticketFilter === "p1" && (t.priority !== "P1" || t.status === "resolved")) return false;
      if (ticketFilter === "open" && t.status === "resolved") return false;
      if (ticketFilter === "resolved" && t.status !== "resolved") return false;
      if (!q) return true;
      const inHistory = (t.recentMessages ?? []).some((m) => m.text.toLowerCase().includes(q));
      return (
        (t.orderCode ?? "").toLowerCase().includes(q) ||
        (t.customerName ?? "").toLowerCase().includes(q) ||
        (t.customerMessage ?? "").toLowerCase().includes(q) ||
        (t.productCode ?? "").toLowerCase().includes(q) ||
        (t.productName ?? "").toLowerCase().includes(q) ||
        (t.productVariant ?? "").toLowerCase().includes(q) ||
        (t.orderSummary ?? "").toLowerCase().includes(q) ||
        (t.stockSizeNote ?? "").toLowerCase().includes(q) ||
        inHistory
      );
    });
    return sortTicketsForDisplay(matched);
  }, [searchQuery, studio.tickets, ticketFilter]);

  const liveScan = useMemo(
    () => scanCskhMessageGuardrails(checkerDraft, ctx),
    [checkerDraft, ctx],
  );

  const handleCustomerMsgInputForNewTicket = (msg: string) => {
    const triaged = detectCustomerInquiryPriority(msg, ctx.industry);
    setNewTicket((prev) => ({
      ...prev,
      customerMessage: msg,
      priority: triaged.priority,
      category: triaged.category,
    }));
  };

  const handleAddTicket = () => {
    const msg = newTicket.customerMessage.trim();
    if (!msg) {
      flashToast("Vui lòng nhập nội dung tin nhắn hoặc vấn đề khách phản ánh.");
      return;
    }
    const created: CskhTicketItem = {
      id: `tkt-${Date.now().toString(36)}`,
      priority: newTicket.priority,
      orderCode: newTicket.orderCode.trim().toUpperCase() || "CHƯA CÓ MÃ ĐƠN",
      customerName: newTicket.customerName.trim() || "Khách hàng trên sàn",
      category: newTicket.category,
      customerMessage: msg,
      safeDraftReply: newTicket.safeDraftReply.trim(),
      status: "open",
      zaloAlerted: false,
      ...(newTicket.productCode.trim() ? { productCode: newTicket.productCode.trim() } : {}),
      ...(newTicket.productName.trim() ? { productName: newTicket.productName.trim() } : {}),
      ...(newTicket.productVariant.trim() ? { productVariant: newTicket.productVariant.trim() } : {}),
      ...(newTicket.stockSizeNote.trim() ? { stockSizeNote: newTicket.stockSizeNote.trim() } : {}),
    };
    updateStudio((prev) => ({ ...prev, tickets: [created, ...prev.tickets] }));
    setAddingTicket(false);
    setNewTicket({
      orderCode: "",
      customerName: "",
      priority: "P2",
      category: "consult_p2",
      productCode: "",
      productName: "",
      productVariant: "",
      stockSizeNote: "",
      customerMessage: "",
      safeDraftReply: "",
    });
    flashToast(`Đã thêm ca trực [${created.priority}] của khách ${created.customerName}.`);
  };

  const handlePatchTicket = (id: string, patch: Partial<CskhTicketItem>) => {
    updateStudio((prev) => ({
      ...prev,
      tickets: prev.tickets.map((t) => (t.id === id ? { ...t, ...patch, demo: undefined } : t)),
    }));
  };

  const handleRemoveTicket = (id: string) => {
    updateStudio((prev) => ({
      ...prev,
      tickets: prev.tickets.filter((t) => t.id !== id),
    }));
  };

  const handleClearDemoTickets = () => {
    updateStudio((prev) => ({
      ...prev,
      tickets: prev.tickets.filter((t) => !t.demo),
    }));
    flashToast("Đã xóa các ca trực mẫu minh họa.");
  };

  const handleAddReview = () => {
    const comment = newReview.customerComment.trim();
    if (!comment) {
      flashToast("Vui lòng nhập nội dung đánh giá của khách.");
      return;
    }
    const created: CskhBadReviewItem = {
      id: `rev-${Date.now().toString(36)}`,
      orderCode: newReview.orderCode.trim().toUpperCase() || "CHƯA RÕ ĐƠN",
      skuName: newReview.skuName.trim() || "Sản phẩm gian hàng",
      stars: newReview.stars,
      customerComment: comment,
      publicReplyDraft: newReview.publicReplyDraft.trim(),
      privateActionNote: "Cần nhắn riêng hỗ trợ trong Chat sàn",
      status: "pending_3b",
    };
    updateStudio((prev) => ({ ...prev, reviews: [created, ...prev.reviews] }));
    setAddingReview(false);
    setNewReview({
      orderCode: "",
      skuName: "",
      stars: 1,
      customerComment: "",
      publicReplyDraft: "",
    });
    flashToast(`Đã ghi nhận đánh giá ${created.stars}⭐ vào danh sách xử lý 3B.`);
  };

  const handlePatchReview = (id: string, patch: Partial<CskhBadReviewItem>) => {
    updateStudio((prev) => ({
      ...prev,
      reviews: prev.reviews.map((r) => (r.id === id ? { ...r, ...patch, demo: undefined } : r)),
    }));
  };

  const handleRemoveReview = (id: string) => {
    updateStudio((prev) => ({
      ...prev,
      reviews: prev.reviews.filter((r) => r.id !== id),
    }));
  };

  const handleClearDemoReviews = () => {
    updateStudio((prev) => ({
      ...prev,
      reviews: prev.reviews.filter((r) => !r.demo),
    }));
    flashToast("Đã xóa đánh giá mẫu minh họa.");
  };

  const handleAddQuickReply = () => {
    const title = newTemplate.title.trim();
    const content = newTemplate.content.trim();
    if (!title || !content) {
      flashToast("Vui lòng nhập tiêu đề và nội dung mẫu câu.");
      return;
    }
    const check = scanCskhMessageGuardrails(content, ctx);
    if (!check.canSendSafely) {
      flashToast("Mẫu câu đang chứa từ khóa vi phạm Vùng B hoặc thiếu khuyến cáo — vui lòng sửa sạch trước khi lưu!");
      setCheckerDraft(content);
      return;
    }
    const created: CskhQuickReplyTemplate = {
      id: `qr-${Date.now().toString(36)}`,
      title,
      scenario: newTemplate.scenario.trim() || "Mẫu trả lời riêng của shop",
      content,
    };
    updateStudio((prev) => ({
      ...prev,
      quickReplies: [created, ...prev.quickReplies],
    }));
    setAddingTemplate(false);
    setNewTemplate({ title: "", scenario: "", content: "" });
    flashToast("Đã lưu mẫu câu trả lời sạch luật vào thư viện của shop.");
  };

  const handleRemoveQuickReply = (id: string) => {
    updateStudio((prev) => ({
      ...prev,
      quickReplies: prev.quickReplies.filter((q) => q.id !== id),
    }));
  };

  const handleResetDefaults = () => {
    const fresh = createDefaultCskhStudioState(botMeta);
    updateStudio(() => fresh);
    flashToast("Đã khôi phục dữ liệu mẫu Trung tâm CSKH mặc định.");
  };

  const handleCopySafeText = async (textToCopy: string) => {
    const trimmed = textToCopy.trim();
    if (!trimmed) {
      flashToast("Chưa có nội dung câu trả lời để sao chép.");
      return;
    }
    const check = scanCskhMessageGuardrails(trimmed, ctx);
    if (!check.canSendSafely) {
      setView("guardrail");
      setCheckerDraft(trimmed);
      flashToast("Phát hiện lỗi Vùng B / Luật ngành hàng! Vui lòng xử lý cảnh báo đỏ trước khi copy gửi khách.");
      return;
    }
    try {
      await navigator.clipboard.writeText(trimmed);
      flashToast("Đã sao chép câu trả lời sạch luật vào clipboard (0 tốn token AI).");
    } catch {
      flashToast("Không thể truy cập clipboard trình duyệt.");
    }
  };

  const handleScanInboxFromPlatform = () => {
    const portal =
      ctx.platform === "shopee"
        ? "Kênh Người Bán Shopee (Shopee Chat & Quản lý Đánh giá)"
        : "TikTok Shop Seller Center (Hộp thư Chat khách hàng & Đánh giá sản phẩm)";
    const lawNote =
      ctx.industry === "tpbvsk"
        ? "bắt buộc kèm câu khuyến cáo TPBVSK khi nêu công dụng"
        : ctx.industry === "cosmetics"
          ? "cấm tuyệt đối từ đặc trị / chữa khỏi / trắng cấp tốc"
          : "tư vấn đúng mã mẫu, số đo size & tồn kho thực tế, không bịa thông số";
    dispatchPromptWithFlush(
      `[QUY CHẾ ĐỌC JSON SIÊU TIẾT KIỆM TOKEN & ĐẦY ĐỦ BỐI CẢNH SELLER CENTER]\nHãy chạy node .agents/skills/cskh-studio-sync/scripts/cskh-studio.mjs summary để đọc chuẩn SLA (${ctx.slaWindowLabel} >= ${studio.sla.slaTargetPct}%) từ ${CSKH_MEMORY_PATH}. Sau đó mở ${portal} bằng agent_browser_open({ url, noSnapshot: true }) rồi dùng agent_browser_json({ source: "network", action: "list" / "read" / "save" }) (KHÔNG chụp snapshot lặp lại từng hội thoại):\n1) Với MỖI hội thoại chưa trả lời, bắt buộc bóc ĐẦY ĐỦ bối cảnh như trên Seller Center gồm:\n   - productCode (mã mẫu/SKU như VD901, HP74...), productName (tên sản phẩm khách đang bấm hỏi), productVariant (màu/size đang xem), productPrice (giá bán), productImage (ảnh thumbnail), productUrl (link SP)\n   - recentMessages: 3–5 tin nhắn gần nhất giữa khách và shop ({ sender: "customer"|"shop", text, time, kind })\n   - orderCode & orderSummary (sản phẩm trong đơn + trạng thái giao hàng nếu có)\n   - stockSizeNote (đối chiếu nhanh tồn kho theo màu/size & thông số bảng size mẫu đó để nhân sự dễ duyệt)\n   - chatUrl (link mở trực tiếp hội thoại đó trên Seller Center) & lastMessageAt\n2) Phân loại đúng P0 / P1 / P2, soạn safeDraftReply sạch luật (${lawNote} & 0 vi phạm VÙNG B) và đẩy toàn bộ lên bảng trong 1 lệnh node .agents/skills/cskh-studio-sync/scripts/cskh-studio.mjs batch-json.\n3) Nếu phát hiện ca P0 khẩn cấp hoặc đòi giao dịch ngoài sàn, bắn ngay cảnh báo sang ${ctx.zaloAlertBotMention}.`,
    );
  };

  const handleFetchTicketDetailFromSeller = (tkt: CskhTicketItem) => {
    const portal = ctx.platform === "shopee" ? "Shopee Seller Chat" : "TikTok Shop Seller Chat";
    dispatchPromptWithFlush(
      `Hãy mở ${portal} (ưu tiên noSnapshot: true + agent_browser_json) tìm đúng hội thoại của khách "${tkt.customerName}"${hasRealOrderCode(tkt.orderCode) ? ` (đơn ${tkt.orderCode})` : ""}, đọc thẻ sản phẩm khách đang hỏi, 3–5 tin nhắn gần nhất, trạng thái đơn hàng và đối chiếu tồn kho/bảng size mẫu đó. Sau đó cập nhật lại đầy đủ productCode, productName, productVariant, productPrice, productImage, productUrl, recentMessages, orderSummary, stockSizeNote, chatUrl và câu trả lời nháp chuẩn xác vào ca này qua cskh-studio.mjs batch-json.`,
    );
  };

  const handleApproveAndSendReply = (tkt: CskhTicketItem) => {
    const reply = (tkt.safeDraftReply ?? "").trim();
    if (!reply) {
      flashToast("Chưa có nội dung bản nháp để duyệt gửi.");
      return;
    }
    const check = scanCskhMessageGuardrails(reply, ctx);
    if (!check.canSendSafely) {
      setView("guardrail");
      setCheckerDraft(reply);
      flashToast("Câu trả lời đang có cảnh báo Vùng B / Luật ngành — vui lòng sửa sạch trước khi duyệt gửi!");
      return;
    }
    const portal = ctx.platform === "shopee" ? "Shopee Seller Chat" : "TikTok Shop Seller Chat";
    const prodHint = [tkt.productCode, tkt.productName, tkt.productVariant].filter(Boolean).join(" · ");
    const nextState: CskhStudioState = {
      ...studio,
      tickets: studio.tickets.map((t) =>
        t.id === tkt.id ? { ...t, status: "resolved", demo: undefined } : t,
      ),
    };
    dispatchPromptWithFlush(
      `[ĐÃ DUYỆT BẢN NHÁP — GỬI TRỰC TIẾP TRÊN ${portal.toUpperCase()}]\nHãy mở đúng hộp thoại của khách "${tkt.customerName}"${tkt.chatUrl ? ` (${tkt.chatUrl})` : ""}${prodHint ? ` [Mẫu: ${prodHint}]` : ""} trên ${portal}, gửi NGUYÊN VĂN câu trả lời đã được nhân sự duyệt dưới đây (không tự ý đổi ý nghĩa, giữ sạch Vùng B), rồi cập nhật trạng thái ca thành resolved trong ${CSKH_MEMORY_PATH}:\n\n"${reply}"`,
      nextState,
    );
  };

  const handleAlertZaloP0ForTicket = (tkt: CskhTicketItem) => {
    const nextState: CskhStudioState = {
      ...studio,
      tickets: studio.tickets.map((t) =>
        t.id === tkt.id ? { ...t, zaloAlerted: true, demo: undefined } : t,
      ),
    };
    const prodLine = [tkt.productCode, tkt.productName, tkt.productVariant].filter(Boolean).join(" · ");
    dispatchPromptWithFlush(
      `[KHẨN CẤP P0 — CSKH ${ctx.brandLabel}] Hãy dùng coordinate_bots bắn ngay chuông cảnh báo P0 về điện thoại chủ shop qua ${ctx.zaloAlertBotMention}:\n- Khách hàng: ${tkt.customerName} · Mã đơn: ${tkt.orderCode}${prodLine ? `\n- Mẫu SP: ${prodLine}` : ""}\n- Phân loại: ${categoryOptions.find((c) => c.id === tkt.category)?.label ?? tkt.category}\n- Tin nhắn khách báo: "${tkt.customerMessage}"\n- Yêu cầu nhân sự trực vào hộp thư sàn tiếp quản trong 15 phút.`,
      nextState,
    );
  };

  const handleAskWarehouseForTicket = (tkt: CskhTicketItem) => {
    const prodLine = [tkt.productCode, tkt.productName, tkt.productVariant].filter(Boolean).join(" · ");
    const askDetail =
      ctx.industry === "cosmetics" || ctx.industry === "tpbvsk"
        ? `Mã lô xuất FEFO, hạn sử dụng và mã video đóng gói 5 bước của đơn ${tkt.orderCode}`
        : `Tồn kho thực tế theo màu/size${prodLine ? ` của mẫu ${prodLine}` : ""}, lịch hàng về (nếu hết size) và đối chiếu camera đóng gói (nếu là đơn ${tkt.orderCode})`;
    dispatchPromptWithFlush(
      `Hãy dùng coordinate_bots (consult: true) phối hợp ngay với đồng đội ${ctx.warehouseBotMention} cùng phòng để kiểm tra cho khách ${tkt.customerName} (Đơn: ${tkt.orderCode}${prodLine ? ` · Mẫu: ${prodLine}` : ""}):\n- Khách nhắn: "${tkt.customerMessage}"\n- Cần Kho Vận đối chiếu: ${askDetail} để CSKH phản hồi chuẩn xác cho khách ngay trong chat sàn.`,
    );
  };

  const handleAiDraftTicketReply = (tkt: CskhTicketItem) => {
    const prodLine = [tkt.productCode, tkt.productName, tkt.productVariant, tkt.productPrice]
      .filter(Boolean)
      .join(" · ");
    const historyBlock = (tkt.recentMessages ?? []).length
      ? `\n- Ngữ cảnh hội thoại gần nhất:\n${(tkt.recentMessages ?? [])
          .map((m) => `  ${m.sender === "shop" ? "Shop" : "Khách"}: ${m.text}`)
          .join("\n")}`
      : "";
    dispatchPromptWithFlush(
      `Dựa trên quy chuẩn CSKH Thời trang của gian hàng ${ctx.brandLabel}, hãy soạn câu trả lời Bản nháp an toàn tuyệt đối (0 vi phạm VÙNG B${ctx.industry === "tpbvsk" ? ", đủ khuyến cáo TPBVSK" : ctx.industry === "cosmetics" ? ", đúng quy định Mỹ phẩm" : ", đúng mã mẫu & số đo size"}) cho ca [${tkt.priority}] của khách ${tkt.customerName} (Đơn: ${tkt.orderCode}):${prodLine ? `\n- Mẫu SP khách hỏi: ${prodLine}` : ""}${tkt.stockSizeNote ? `\n- Tồn kho / Bảng size: ${tkt.stockSizeNote}` : ""}${historyBlock}\n- Tin nhắn mới nhất của khách: "${tkt.customerMessage}"\nSau khi kiểm tra an toàn, hãy cập nhật bản nháp vào ca này trong ${CSKH_MEMORY_PATH}.`,
    );
  };

  const handleAiDraftReview3B = (rev: CskhBadReviewItem) => {
    dispatchPromptWithFlush(
      `Hãy áp dụng đúng công thức 3B (1. Bình tĩnh cảm ơn & thấu hiểu -> 2. Soạn tin nhắn riêng hỗ trợ trong Chat sàn -> 3. Soạn câu phản hồi công khai 3 câu lịch sự, tuyệt đối cấm hứa tặng tiền/quà đổi 5 sao và cấm VÙNG B) cho đánh giá ${rev.stars}⭐ đơn ${rev.orderCode} (${rev.skuName}):\n- Khách đánh giá: "${rev.customerComment}"\nCập nhật trực tiếp lên Bảng CSKH qua lệnh node .agents/skills/cskh-studio-sync/scripts/cskh-studio.mjs upsert-review --order "${rev.orderCode}".`,
    );
  };

  const handleReportReviewRootCauseToWarehouse = (rev: CskhBadReviewItem) => {
    dispatchPromptWithFlush(
      `Hãy dùng coordinate_bots chuyển thông tin lỗi gốc từ đánh giá ${rev.stars}⭐ của đơn ${rev.orderCode} (${rev.skuName}) sang đồng đội ${ctx.warehouseBotMention} cùng phòng:\n- Nội dung khách phản ánh: "${rev.customerComment}"\n- Đề nghị Kho Vận kiểm tra lại khâu đóng gói 5 bước / tuyến ĐVVC và mã lô xuất của đơn này.`,
    );
  };

  const handleAiRewriteCleanGuardrail = () => {
    const raw = checkerDraft.trim();
    if (!raw) {
      flashToast("Vui lòng nhập câu trả lời cần viết lại vào khung kiểm duyệt.");
      return;
    }
    const issues = liveScan.violations.map((v) => `- ${v.reason} (Dính: "${v.matchedText}")`).join("\n");
    dispatchPromptWithFlush(
      `Hãy viết lại câu trả lời CSKH dưới đây cho gian hàng ${ctx.brandLabel} sao cho lịch sự, tự nhiên, giữ đúng ý hỗ trợ khách nhưng SẠCH 100% các lỗi rào chắn pháp lý & VÙNG B sau:\n${issues || "- Kiểm tra chuẩn văn phong Em/Shop - Anh/Chị của gian hàng."}\n\nCâu gốc cần viết lại:\n"${raw}"`,
    );
  };

  return (
    <main
      data-bot-tool="customer-care"
      aria-label={ctx.headerTitle}
      className="flex min-h-0 flex-1 flex-col overflow-hidden bg-app text-ink"
    >
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-hairline/50 bg-panel/80 px-4 py-3 backdrop-blur-md">
        <div className="flex min-w-0 items-center gap-3 pl-9 md:pl-0">
          <BotAvatar bot={bot} size={34} animated={false} label={bot.name} />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="truncate text-[15px] font-semibold text-ink">{ctx.headerTitle}</h1>
              <span className="rounded-full bg-success/15 px-2.5 py-0.5 text-[11px] font-semibold text-success">
                {ctx.brandLabel}
              </span>
            </div>
            <p className="truncate text-[12px] text-ink-secondary">{ctx.headerSubtitle}</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            className="flex items-center gap-1 overflow-x-auto rounded-full border border-hairline/40 bg-inset p-0.5"
            role="tablist"
            aria-label="Phân hệ CSKH"
          >
            <button
              type="button"
              role="tab"
              aria-selected={view === "triage"}
              onClick={() => setView("triage")}
              className={cn(
                "inline-flex h-7 items-center gap-1.5 rounded-full px-3 text-[12px] font-medium whitespace-nowrap transition-colors",
                view === "triage"
                  ? "bg-success text-success-ink font-semibold"
                  : "text-ink-secondary hover:text-ink",
              )}
            >
              <Headset size={13} />
              Ca Nóng P0/P1 & Đánh Giá ({openP0Tickets.length + openP1Tickets.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={view === "guardrail"}
              onClick={() => setView("guardrail")}
              className={cn(
                "inline-flex h-7 items-center gap-1.5 rounded-full px-3 text-[12px] font-medium whitespace-nowrap transition-colors",
                view === "guardrail"
                  ? "bg-success text-success-ink font-semibold"
                  : "text-ink-secondary hover:text-ink",
              )}
            >
              <ShieldCheck size={13} />
              Kiểm Duyệt Luật & Mẫu Nhanh
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={view === "playbook"}
              onClick={() => setView("playbook")}
              className={cn(
                "inline-flex h-7 items-center gap-1.5 rounded-full px-3 text-[12px] font-medium whitespace-nowrap transition-colors",
                view === "playbook"
                  ? "bg-success text-success-ink font-semibold"
                  : "text-ink-secondary hover:text-ink",
              )}
            >
              <BookOpen size={13} />
              Sổ Tay Tư Vấn & SLA
            </button>
          </div>

          <button
            type="button"
            data-bot-tool-switch="chat"
            onClick={handleSwitchToChatSafe}
            className="inline-flex h-8 items-center gap-1.5 rounded-full border border-hairline/50 bg-raised px-3 text-[12px] font-medium text-ink hover:bg-raised-hover"
          >
            <MessageSquare size={14} />
            Chế độ Chat AI
          </button>

          <button
            type="button"
            onClick={() => dispatch({ type: "toggleSettings", open: true })}
            title="Cài đặt bot"
            aria-label="Cài đặt bot"
            className="inline-flex size-8 items-center justify-center rounded-full border border-hairline/40 bg-raised text-ink-secondary hover:bg-raised-hover hover:text-ink"
          >
            <Settings size={14} />
          </button>
        </div>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
        <div className="mx-auto flex w-full max-w-[1380px] flex-col gap-4">
          {toast && (
            <div
              role="status"
              className="rounded-xl border border-success/30 bg-success/10 px-3.5 py-2 text-[12px] text-success"
            >
              {toast}
            </div>
          )}

          {view === "triage" && (
            <div className="flex flex-col gap-3.5">
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <KpiCard
                  label={ctx.slaWindowLabel}
                  value={effectiveChatPct !== null ? `${effectiveChatPct}%` : "Chưa đo"}
                  hint={
                    studio.sla.currentChatResponsePct === null && studio.sla.lastKnownChatResponseDate
                      ? `Đo gần nhất ${studio.sla.lastKnownChatResponseDate} · Chuẩn >= ${effectiveSlaTarget}% · Shop: ${studio.sla.shopRating !== null ? `${studio.sla.shopRating}⭐` : "—"}`
                      : `Chuẩn sàn >= ${effectiveSlaTarget}% · Đánh giá: ${studio.sla.shopRating !== null ? `${studio.sla.shopRating}⭐` : "—"}`
                  }
                  tone={
                    effectiveChatPct === null ? "ink" : slaBelowTarget ? "danger" : "success"
                  }
                />
                <KpiCard
                  label="Ca khẩn cấp P0 đang mở"
                  value={`${openP0Tickets.length} ca`}
                  hint={ctx.p0Hint}
                  tone={openP0Tickets.length > 0 ? "danger" : "ink"}
                />
                <KpiCard
                  label="Ca ưu tiên P1 chờ phối hợp"
                  value={`${openP1Tickets.length} ca`}
                  hint={ctx.p1Hint}
                  tone={openP1Tickets.length > 0 ? "warning" : "ink"}
                />
                <KpiCard
                  label="Đánh giá 1–3⭐ chờ quy trình 3B"
                  value={`${pending3bReviews.length} đánh giá`}
                  hint={ctx.platformHealthBadge}
                  tone={pending3bReviews.length > 0 ? "warning" : "ink"}
                />
              </div>

              {(openP0Tickets.length > 0 || slaBelowTarget) && (
                <div
                  role="alert"
                  className="flex flex-wrap items-center gap-2 rounded-xl border border-danger/50 bg-danger/10 px-3.5 py-2.5 text-[12px] text-danger"
                >
                  <ShieldAlert size={15} className="shrink-0" />
                  <div className="min-w-0 flex-1">
                    {openP0Tickets.length > 0 && (
                      <span>
                        <strong>Cảnh báo KHẨN P0 ({openP0Tickets.length} ca đang mở):</strong> Dừng tư vấn chốt đơn, hướng dẫn khách ngưng dùng an toàn ngay trong chat sàn và bấm{" "}
                        <strong>Bắn Zalo khẩn</strong> để nhân sự chuyên môn tiếp quản trong 15 phút.{" "}
                      </span>
                    )}
                    {slaBelowTarget && (
                      <span>
                        <strong>Cảnh báo tụt SLA phản hồi Chat:</strong> Hiện ở mức{" "}
                        {effectiveChatPct}% (thấp hơn chuẩn {effectiveSlaTarget}%).
                      </span>
                    )}
                  </div>
                </div>
              )}

              <section className="rounded-2xl border border-hairline/50 bg-card p-4 space-y-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2.5">
                  <div>
                    <h2 className="text-[14px] font-semibold text-ink">
                      1. Hàng Đợi Trực Ca Hỗ Trợ Khách Hàng (Sàng Lọc P0 / P1 / P2)
                    </h2>
                    <p className="text-[12px] text-ink-secondary">
                      Mọi câu trả lời nháp trên bảng đều được quét tự động qua tường lửa Vùng B{ctx.industry === "tpbvsk" ? " & Luật TPBVSK" : ctx.industry === "cosmetics" ? " & Luật Mỹ phẩm" : ""} trước khi sao chép gửi khách.
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void fetchFromServerMemory(true)}
                      className="inline-flex h-8 items-center gap-1.5 rounded-full border border-hairline/50 bg-raised px-3 text-[12px] font-medium text-ink hover:bg-raised-hover"
                    >
                      <RefreshCw size={13} />
                      Đồng bộ từ Bot
                    </button>
                    <button
                      type="button"
                      onClick={handleScanInboxFromPlatform}
                      className="inline-flex h-8 items-center gap-1.5 rounded-full bg-accent px-3.5 text-[12px] font-semibold text-accent-ink hover:opacity-90"
                    >
                      <Search size={13} />
                      Giao AI quét hộp thư Chat & Đánh giá trên sàn
                    </button>
                    <button
                      type="button"
                      onClick={() => setAddingTicket((v) => !v)}
                      className="inline-flex h-8 items-center gap-1.5 rounded-full border border-hairline/50 bg-raised px-3 text-[12px] font-medium text-ink hover:bg-raised-hover"
                    >
                      <Plus size={13} />
                      Ghi nhận ca mới
                    </button>
                    {hasDemoTickets && (
                      <button
                        type="button"
                        onClick={handleClearDemoTickets}
                        className="inline-flex h-8 items-center gap-1.5 rounded-full border border-hairline/50 bg-raised px-3 text-[12px] font-medium text-ink-secondary hover:bg-raised-hover hover:text-ink"
                      >
                        <Trash2 size={13} />
                        Xóa ca mẫu
                      </button>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {(
                      [
                        { id: "open", label: `Đang mở (${openTicketsCount})` },
                        { id: "p0", label: `🚨 Khẩn P0 (${openP0Tickets.length})` },
                        { id: "p1", label: `🟠 Ưu tiên P1 (${openP1Tickets.length})` },
                        { id: "resolved", label: `Đã đóng (${resolvedTicketsCount})` },
                        { id: "all", label: `Tất cả (${studio.tickets.length})` },
                      ] as const
                    ).map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setTicketFilter(f.id)}
                        className={cn(
                          "h-7 rounded-full border px-2.5 text-[11.5px] font-medium transition-colors",
                          ticketFilter === f.id
                            ? "border-success/50 bg-success/15 text-success font-semibold"
                            : "border-hairline/50 bg-inset text-ink-secondary hover:text-ink",
                        )}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>

                  <input
                    type="search"
                    placeholder={ctx.searchPlaceholder}
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="h-8 w-full max-w-[300px] rounded-lg border border-hairline/50 bg-inset px-2.5 text-[12px] text-ink outline-none focus:border-accent"
                  />
                </div>

                {addingTicket && (
                  <div className="grid grid-cols-1 gap-2.5 rounded-xl border border-hairline/50 bg-inset/70 p-3 sm:grid-cols-2 lg:grid-cols-4">
                    <input
                      type="text"
                      placeholder="Tên khách hàng"
                      value={newTicket.customerName}
                      onChange={(e) => setNewTicket({ ...newTicket, customerName: e.target.value })}
                      className={fieldCls}
                    />
                    <input
                      type="text"
                      placeholder="Mã đơn hàng (nếu có)"
                      value={newTicket.orderCode}
                      onChange={(e) => setNewTicket({ ...newTicket, orderCode: e.target.value })}
                      className={fieldCls}
                    />
                    <select
                      aria-label="Mức ưu tiên ca mới"
                      value={newTicket.priority}
                      onChange={(e) =>
                        setNewTicket({ ...newTicket, priority: e.target.value as CskhTicketPriority })
                      }
                      className={fieldCls}
                    >
                      <option value="P0">P0 · Khẩn cấp ({ctx.p0Hint})</option>
                      <option value="P1">P1 · Ưu tiên ({ctx.p1Hint})</option>
                      <option value="P2">P2 · Tư vấn mẫu / size</option>
                    </select>
                    <select
                      aria-label="Nhóm tình huống"
                      value={newTicket.category}
                      onChange={(e) =>
                        setNewTicket({ ...newTicket, category: e.target.value as CskhTicketCategory })
                      }
                      className={fieldCls}
                    >
                      {categoryOptions.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.label}
                        </option>
                      ))}
                    </select>
                    <input
                      type="text"
                      placeholder="Mã mẫu / SKU (vd: VD901, HP74)"
                      value={newTicket.productCode}
                      onChange={(e) => setNewTicket({ ...newTicket, productCode: e.target.value })}
                      className={fieldCls}
                    />
                    <input
                      type="text"
                      placeholder="Tên sản phẩm khách đang hỏi"
                      value={newTicket.productName}
                      onChange={(e) => setNewTicket({ ...newTicket, productName: e.target.value })}
                      className={fieldCls}
                    />
                    <input
                      type="text"
                      placeholder="Phân loại màu / size (vd: Trắng · 2XL)"
                      value={newTicket.productVariant}
                      onChange={(e) => setNewTicket({ ...newTicket, productVariant: e.target.value })}
                      className={fieldCls}
                    />
                    <input
                      type="text"
                      placeholder="Tồn kho / Ghi chú bảng size (nếu có)"
                      value={newTicket.stockSizeNote}
                      onChange={(e) => setNewTicket({ ...newTicket, stockSizeNote: e.target.value })}
                      className={fieldCls}
                    />
                    <input
                      type="text"
                      placeholder="Dán tin nhắn khách gửi (tự động nhận diện cờ P0 / P1)..."
                      value={newTicket.customerMessage}
                      onChange={(e) => handleCustomerMsgInputForNewTicket(e.target.value)}
                      className={cn(fieldCls, "sm:col-span-2")}
                    />
                    <input
                      type="text"
                      placeholder="Bản nháp câu trả lời (có thể để trống nhờ AI soạn)"
                      value={newTicket.safeDraftReply}
                      onChange={(e) => setNewTicket({ ...newTicket, safeDraftReply: e.target.value })}
                      className={fieldCls}
                    />
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={handleAddTicket}
                        className="h-9 flex-1 rounded-lg bg-success px-3 text-[12px] font-semibold text-success-ink"
                      >
                        Lưu ca trực
                      </button>
                      <button
                        type="button"
                        onClick={() => setAddingTicket(false)}
                        className="h-9 rounded-lg border border-hairline/50 bg-card px-2.5 text-[12px] text-ink-secondary"
                      >
                        Hủy
                      </button>
                    </div>
                  </div>
                )}

                <div className="space-y-2.5">
                  {filteredTickets.length === 0 ? (
                    <div className="rounded-xl border border-hairline/40 bg-inset/30 px-4 py-8 text-center text-[12.5px] text-ink-secondary">
                      Không có ca trực nào khớp bộ lọc hiện tại. Bấm{" "}
                      <strong>Giao AI quét hộp thư Chat & Đánh giá trên sàn</strong> để cập nhật mới.
                    </div>
                  ) : (
                    filteredTickets.map((tkt) => {
                      const replyScan = scanCskhMessageGuardrails(tkt.safeDraftReply, ctx);
                      const productImgUrl = safeHttpUrl(tkt.productImage);
                      const productLinkUrl = safeHttpUrl(tkt.productUrl);
                      const sellerChatUrl = safeHttpUrl(tkt.chatUrl);
                      const hasProductContext = Boolean(
                        tkt.productCode || tkt.productName || tkt.productVariant || tkt.productPrice || productImgUrl,
                      );
                      const historyMessages = tkt.recentMessages ?? [];
                      return (
                        <div
                          key={tkt.id}
                          className="rounded-xl border border-hairline/50 bg-inset/35 p-3.5 space-y-2.5"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-2">
                              <select
                                aria-label={`Mức ưu tiên ${tkt.customerName}`}
                                value={tkt.priority}
                                onChange={(e) =>
                                  handlePatchTicket(tkt.id, {
                                    priority: e.target.value as CskhTicketPriority,
                                  })
                                }
                                className={cn(
                                  "h-7 rounded-full border px-2.5 text-[11px] outline-none",
                                  PRIORITY_BADGE[tkt.priority],
                                )}
                              >
                                <option value="P0" className="bg-card text-ink">P0 · KHẨN</option>
                                <option value="P1" className="bg-card text-ink">P1 · ƯU TIÊN</option>
                                <option value="P2" className="bg-card text-ink">P2 · TƯ VẤN</option>
                              </select>
                              <span className="text-[13px] font-semibold text-ink">
                                {tkt.customerName}
                              </span>
                              {hasRealOrderCode(tkt.orderCode) ? (
                                <span className="rounded-md border border-hairline/50 bg-card px-2 py-0.5 font-mono text-[11.5px] text-ink-secondary">
                                  Đơn #{tkt.orderCode}
                                </span>
                              ) : (
                                <span className="rounded-md border border-hairline/40 bg-inset px-2 py-0.5 text-[11px] text-ink-tertiary">
                                  Hỏi trước khi mua
                                </span>
                              )}
                              {tkt.lastMessageAt && (
                                <span className="inline-flex items-center gap-1 text-[11px] text-ink-tertiary">
                                  <Clock size={11} />
                                  {formatTicketTimestamp(tkt.lastMessageAt)}
                                </span>
                              )}
                              <span className="text-[11.5px] text-ink-tertiary">
                                {categoryOptions.find((c) => c.id === tkt.category)?.label}
                              </span>
                              {tkt.demo && (
                                <span className="rounded bg-raised px-1.5 py-0.5 text-[10px] text-ink-tertiary">
                                  Mẫu
                                </span>
                              )}
                            </div>

                            <div className="flex flex-wrap items-center gap-2">
                              {sellerChatUrl && (
                                <a
                                  href={sellerChatUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex h-7 items-center gap-1 rounded-lg border border-hairline/50 bg-card px-2 text-[11.5px] font-medium text-accent-text hover:bg-raised"
                                >
                                  <ExternalLink size={11} />
                                  Mở chat Seller
                                </a>
                              )}
                              <select
                                aria-label={`Trạng thái ca ${tkt.customerName}`}
                                value={tkt.status}
                                onChange={(e) =>
                                  handlePatchTicket(tkt.id, {
                                    status: e.target.value as CskhTicketStatus,
                                  })
                                }
                                className="h-7 rounded-lg border border-hairline/50 bg-card px-2 text-[11.5px] text-ink outline-none focus:border-accent"
                              >
                                {TICKET_STATUS_OPTIONS.map((st) => (
                                  <option key={st.id} value={st.id}>
                                    {st.label}
                                  </option>
                                ))}
                              </select>
                              <button
                                type="button"
                                onClick={() => handleRemoveTicket(tkt.id)}
                                title="Xóa ca này"
                                className="rounded p-1 text-ink-tertiary hover:bg-raised hover:text-danger"
                              >
                                <Trash2 size={13} />
                              </button>
                            </div>
                          </div>

                          {hasProductContext ? (
                            <div className="flex items-center gap-3 rounded-lg border border-hairline/50 bg-card px-3 py-2">
                              {productImgUrl ? (
                                <img
                                  src={productImgUrl}
                                  alt={tkt.productName || tkt.productCode || "Sản phẩm"}
                                  className="size-11 shrink-0 rounded-md border border-hairline/40 object-cover"
                                  loading="lazy"
                                />
                              ) : (
                                <div className="flex size-11 shrink-0 items-center justify-center rounded-md border border-hairline/40 bg-inset text-ink-tertiary">
                                  <Shirt size={18} />
                                </div>
                              )}
                              <div className="min-w-0 flex-1 space-y-0.5">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  {tkt.productCode && (
                                    <span className="rounded bg-accent/15 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-accent-text">
                                      {tkt.productCode}
                                    </span>
                                  )}
                                  <span className="truncate text-[12.5px] font-semibold text-ink">
                                    {tkt.productName || "Sản phẩm khách đang hỏi"}
                                  </span>
                                </div>
                                <div className="flex flex-wrap items-center gap-2 text-[11.5px] text-ink-secondary">
                                  {tkt.productVariant && <span>Phân loại: <strong>{tkt.productVariant}</strong></span>}
                                  {tkt.productPrice && (
                                    <span className="font-mono font-semibold text-success">
                                      {tkt.productPrice}
                                    </span>
                                  )}
                                  {productLinkUrl && (
                                    <a
                                      href={productLinkUrl}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="inline-flex items-center gap-0.5 text-accent-text hover:underline"
                                    >
                                      Xem SP <ExternalLink size={10} />
                                    </a>
                                  )}
                                </div>
                              </div>
                            </div>
                          ) : (
                            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-warning/35 bg-warning/10 px-3 py-1.5 text-[11.5px] text-warning">
                              <span className="inline-flex items-center gap-1.5">
                                <Shirt size={12} />
                                Chưa có thẻ mẫu SP đính kèm — cần kéo chi tiết sản phẩm & lịch sử chat từ Seller để duyệt chính xác.
                              </span>
                              <button
                                type="button"
                                onClick={() => handleFetchTicketDetailFromSeller(tkt)}
                                className="inline-flex h-6 items-center gap-1 rounded-full border border-warning/50 bg-card px-2.5 text-[11px] font-semibold text-ink hover:bg-raised"
                              >
                                <Search size={10} />
                                Lấy chi tiết mẫu từ Seller
                              </button>
                            </div>
                          )}

                          {(tkt.orderSummary || tkt.stockSizeNote) && (
                            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-lg border border-hairline/40 bg-card/60 px-3 py-1.5 text-[11.5px] text-ink-secondary">
                              {tkt.orderSummary && (
                                <span className="inline-flex items-center gap-1.5">
                                  <Package size={12} className="shrink-0 text-ink-tertiary" />
                                  <span>
                                    <strong>Đơn hàng:</strong> {tkt.orderSummary}
                                  </span>
                                </span>
                              )}
                              {tkt.stockSizeNote && (
                                <span className="inline-flex items-center gap-1.5">
                                  <Ruler size={12} className="shrink-0 text-accent-text" />
                                  <span>
                                    <strong>Size & Tồn kho:</strong> {tkt.stockSizeNote}
                                  </span>
                                </span>
                              )}
                            </div>
                          )}

                          {historyMessages.length > 0 ? (
                            <div className="rounded-lg border border-hairline/40 bg-card/70 p-2.5 space-y-1.5">
                              <div className="text-[11px] font-semibold uppercase tracking-wide text-ink-tertiary">
                                Ngữ cảnh hội thoại gần nhất ({historyMessages.length} tin)
                              </div>
                              <div className="max-h-44 space-y-1.5 overflow-y-auto pr-1">
                                {historyMessages.map((msg, idx) => (
                                  <div
                                    key={`${tkt.id}-m-${idx}`}
                                    className={cn(
                                      "flex flex-col rounded-lg px-2.5 py-1.5 text-[12px] leading-relaxed",
                                      msg.sender === "shop"
                                        ? "ml-6 border border-accent/25 bg-accent/10 text-ink"
                                        : "mr-6 border border-hairline/40 bg-inset/80 text-ink",
                                    )}
                                  >
                                    <div className="flex items-center justify-between gap-2 text-[10.5px] text-ink-tertiary">
                                      <span className="font-semibold">
                                        {msg.sender === "shop" ? "Shop đã nhắn" : tkt.customerName}
                                        {msg.kind === "product"
                                          ? " · [Thẻ SP]"
                                          : msg.kind === "order"
                                            ? " · [Đơn hàng]"
                                            : msg.kind === "image"
                                              ? " · [Ảnh]"
                                              : ""}
                                      </span>
                                      {msg.time && <span>{msg.time}</span>}
                                    </div>
                                    <div className="whitespace-pre-wrap">{msg.text}</div>
                                  </div>
                                ))}
                              </div>
                            </div>
                          ) : (
                            <div className="rounded-lg border border-hairline/40 bg-card/70 px-3 py-2 text-[12.5px] text-ink">
                              <span className="font-semibold text-ink-secondary">Khách nhắn: </span>
                              {tkt.customerMessage}
                            </div>
                          )}

                          <div className="space-y-1.5">
                            <div className="flex flex-wrap items-center justify-between gap-2 text-[11.5px]">
                              <span className="font-medium text-ink-secondary">
                                Bản nháp phản hồi trên Chat sàn:
                              </span>
                              {(tkt.safeDraftReply ?? "").trim() && (
                                <span
                                  className={cn(
                                    "inline-flex items-center gap-1 font-semibold",
                                    replyScan.canSendSafely ? "text-success" : "text-danger",
                                  )}
                                >
                                  {replyScan.canSendSafely ? (
                                    <>
                                      <CheckCircle2 size={12} /> Sạch Vùng B & Luật ngành
                                    </>
                                  ) : (
                                    <>
                                      <AlertTriangle size={12} /> Phát hiện {replyScan.violations.length} lỗi cần sửa
                                    </>
                                  )}
                                </span>
                              )}
                            </div>
                            <textarea
                              rows={2}
                              aria-label={`Bản nháp trả lời ${tkt.customerName}`}
                              value={tkt.safeDraftReply}
                              placeholder="Nhập bản nháp trả lời hoặc bấm 'AI soạn câu trả lời'..."
                              onChange={(e) =>
                                handlePatchTicket(tkt.id, { safeDraftReply: e.target.value })
                              }
                              className="w-full rounded-lg border border-hairline/50 bg-card p-2.5 text-[12.5px] leading-relaxed text-ink outline-none focus:border-accent"
                            />
                          </div>

                          <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                            <div className="flex flex-wrap items-center gap-1.5">
                              {tkt.priority === "P0" && (
                                <button
                                  type="button"
                                  onClick={() => handleAlertZaloP0ForTicket(tkt)}
                                  className={cn(
                                    "inline-flex h-7 items-center gap-1.5 rounded-full px-3 text-[11.5px] font-semibold",
                                    tkt.zaloAlerted
                                      ? "border border-warning/50 bg-warning/15 text-warning"
                                      : "bg-danger text-accent-ink hover:opacity-90",
                                  )}
                                >
                                  <Send size={11} />
                                  {tkt.zaloAlerted ? "Đã báo Zalo · Bắn lại" : "🚨 Bắn chuông Zalo khẩn"}
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => handleAskWarehouseForTicket(tkt)}
                                className="inline-flex h-7 items-center gap-1 rounded-full border border-hairline/50 bg-raised px-2.5 text-[11.5px] font-medium text-ink hover:bg-raised-hover"
                              >
                                <Truck size={11} />
                                Hỏi {ctx.warehouseBotMention}
                              </button>
                              <button
                                type="button"
                                onClick={() => handleAiDraftTicketReply(tkt)}
                                className="inline-flex h-7 items-center gap-1 rounded-full border border-accent/40 bg-accent/15 px-2.5 text-[11.5px] font-semibold text-accent-text hover:bg-accent/25"
                              >
                                <Sparkles size={11} />
                                AI soạn lại
                              </button>
                            </div>

                            <div className="flex flex-wrap items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  setCheckerDraft(tkt.safeDraftReply);
                                  setView("guardrail");
                                }}
                                className="inline-flex h-7 items-center gap-1 rounded-full border border-hairline/50 bg-card px-2.5 text-[11.5px] text-ink-secondary hover:bg-raised hover:text-ink"
                              >
                                <ShieldCheck size={11} />
                                Soi chi tiết
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleCopySafeText(tkt.safeDraftReply)}
                                className="inline-flex h-7 items-center gap-1 rounded-full border border-success/50 bg-success/15 px-3 text-[11.5px] font-semibold text-success hover:bg-success/25"
                              >
                                <ClipboardCopy size={11} />
                                Copy sạch luật
                              </button>
                              <button
                                type="button"
                                onClick={() => handleApproveAndSendReply(tkt)}
                                className="inline-flex h-7 items-center gap-1 rounded-full bg-success px-3 text-[11.5px] font-semibold text-success-ink hover:opacity-90"
                              >
                                <Send size={11} />
                                Duyệt & Giao AI gửi
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </section>

              <section className="rounded-2xl border border-hairline/50 bg-card p-4 space-y-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-[14px] font-semibold text-ink">
                      2. Xử Lý Đánh Giá 1–3⭐ Theo Quy Trình 3B (Cấm Đổi Tiền/Quà Lấy 5 Sao)
                    </h2>
                    <p className="text-[12px] text-ink-secondary">
                      3B chuẩn sàn: (1) Bình tĩnh cảm ơn & nhận trách nhiệm · (2) Nhắn riêng trong Chat sàn để giải quyết quyền lợi · (3) Phản hồi công khai 3 câu lịch sự & chuyển lỗi gốc về Kho Vận.
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setAddingReview((v) => !v)}
                      className="inline-flex h-8 items-center gap-1.5 rounded-full border border-hairline/50 bg-raised px-3 text-[12px] font-medium text-ink hover:bg-raised-hover"
                    >
                      <Plus size={13} />
                      Thêm đánh giá xấu
                    </button>
                    {hasDemoReviews && (
                      <button
                        type="button"
                        onClick={handleClearDemoReviews}
                        className="inline-flex h-8 items-center gap-1.5 rounded-full border border-hairline/50 bg-raised px-3 text-[12px] font-medium text-ink-secondary hover:bg-raised-hover hover:text-ink"
                      >
                        <Trash2 size={13} />
                        Xóa đánh giá mẫu
                      </button>
                    )}
                  </div>
                </div>

                {addingReview && (
                  <div className="grid grid-cols-1 gap-2.5 rounded-xl border border-hairline/50 bg-inset/70 p-3 sm:grid-cols-2 lg:grid-cols-5">
                    <input
                      type="text"
                      placeholder="Mã đơn hàng"
                      value={newReview.orderCode}
                      onChange={(e) => setNewReview({ ...newReview, orderCode: e.target.value })}
                      className={fieldCls}
                    />
                    <input
                      type="text"
                      placeholder="Tên sản phẩm SKU"
                      value={newReview.skuName}
                      onChange={(e) => setNewReview({ ...newReview, skuName: e.target.value })}
                      className={fieldCls}
                    />
                    <select
                      aria-label="Số sao đánh giá"
                      value={newReview.stars}
                      onChange={(e) =>
                        setNewReview({ ...newReview, stars: Number(e.target.value) as 1 | 2 | 3 })
                      }
                      className={fieldCls}
                    >
                      <option value={1}>1 ⭐ (Rất không hài lòng)</option>
                      <option value={2}>2 ⭐ (Không hài lòng)</option>
                      <option value={3}>3 ⭐ (Bình thường / Góp ý)</option>
                    </select>
                    <input
                      type="text"
                      placeholder="Nội dung khách đánh giá..."
                      value={newReview.customerComment}
                      onChange={(e) => setNewReview({ ...newReview, customerComment: e.target.value })}
                      className={fieldCls}
                    />
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={handleAddReview}
                        className="h-9 flex-1 rounded-lg bg-success px-3 text-[12px] font-semibold text-success-ink"
                      >
                        Lưu
                      </button>
                      <button
                        type="button"
                        onClick={() => setAddingReview(false)}
                        className="h-9 rounded-lg border border-hairline/50 bg-card px-2.5 text-[12px] text-ink-secondary"
                      >
                        Hủy
                      </button>
                    </div>
                  </div>
                )}

                <div className="space-y-2.5">
                  {studio.reviews.length === 0 ? (
                    <div className="rounded-xl border border-hairline/40 bg-inset/30 px-4 py-7 text-center text-[12px] text-ink-secondary">
                      Hiện không có đánh giá 1–3⭐ nào tồn đọng.
                    </div>
                  ) : (
                    studio.reviews.map((rev) => (
                      <div
                        key={rev.id}
                        className="rounded-xl border border-hairline/50 bg-inset/35 p-3.5 space-y-2.5"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="inline-flex items-center gap-1 rounded-full border border-warning/50 bg-warning/15 px-2.5 py-0.5 text-[11.5px] font-semibold text-warning">
                              <Star size={11} />
                              {rev.stars} Sao
                            </span>
                            <span className="font-semibold text-[13px] text-ink">{rev.skuName}</span>
                            <span className="rounded-md border border-hairline/50 bg-card px-2 py-0.5 font-mono text-[11.5px] text-ink-secondary">
                              {rev.orderCode}
                            </span>
                          </div>
                          <div className="flex items-center gap-2">
                            <select
                              aria-label={`Trạng thái 3B ${rev.orderCode}`}
                              value={rev.status}
                              onChange={(e) =>
                                handlePatchReview(rev.id, { status: e.target.value as CskhReviewStatus })
                              }
                              className="h-7 rounded-lg border border-hairline/50 bg-card px-2 text-[11.5px] text-ink outline-none focus:border-accent"
                            >
                              {REVIEW_STATUS_OPTIONS.map((opt) => (
                                <option key={opt.id} value={opt.id}>
                                  {opt.label}
                                </option>
                              ))}
                            </select>
                            <button
                              type="button"
                              onClick={() => handleRemoveReview(rev.id)}
                              title="Xóa đánh giá này"
                              className="rounded p-1 text-ink-tertiary hover:bg-raised hover:text-danger"
                            >
                              <Trash2 size={13} />
                            </button>
                          </div>
                        </div>

                        <div className="rounded-lg border border-hairline/40 bg-card/70 px-3 py-2 text-[12.5px] text-ink">
                          <span className="font-semibold text-ink-secondary">Khách đánh giá: </span>
                          {rev.customerComment}
                        </div>

                        <textarea
                          rows={2}
                          aria-label={`Phản hồi công khai ${rev.orderCode}`}
                          value={rev.publicReplyDraft}
                          placeholder="Bản nháp phản hồi công khai dưới đánh giá (3 câu lịch sự, sạch Vùng B)..."
                          onChange={(e) =>
                            handlePatchReview(rev.id, { publicReplyDraft: e.target.value })
                          }
                          className="w-full rounded-lg border border-hairline/50 bg-card p-2.5 text-[12.5px] leading-relaxed text-ink outline-none focus:border-accent"
                        />

                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleAiDraftReview3B(rev)}
                              className="inline-flex h-7 items-center gap-1 rounded-full border border-accent/40 bg-accent/15 px-2.5 text-[11.5px] font-semibold text-accent-text hover:bg-accent/25"
                            >
                              <Sparkles size={11} />
                              AI soạn phản hồi 3B
                            </button>
                            <button
                              type="button"
                              onClick={() => handleReportReviewRootCauseToWarehouse(rev)}
                              className="inline-flex h-7 items-center gap-1 rounded-full border border-hairline/50 bg-raised px-2.5 text-[11.5px] font-medium text-ink hover:bg-raised-hover"
                            >
                              <Truck size={11} />
                              Báo lỗi gốc {ctx.warehouseBotMention}
                            </button>
                          </div>
                          <button
                            type="button"
                            onClick={() => void handleCopySafeText(rev.publicReplyDraft)}
                            className="inline-flex h-7 items-center gap-1 rounded-full bg-success px-3 text-[11.5px] font-semibold text-success-ink hover:opacity-90"
                          >
                            <ClipboardCopy size={11} />
                            Copy câu đáp công khai
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </section>
            </div>
          )}

          {view === "guardrail" && (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
              <section className="rounded-2xl border border-hairline/50 bg-card p-4 space-y-3.5 lg:col-span-7">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-[14px] font-semibold text-ink">
                      Trạm Soạn & Kiểm Duyệt Tin Nhắn Sạch Luật Tức Thì (0 Token AI)
                    </h2>
                    <p className="text-[12px] text-ink-secondary">
                      Dán tin nhắn dự kiến gửi khách để quét tự động Tường lửa VÙNG B ({ctx.platform === "shopee" ? "Shopee" : "TikTok Shop"}) & Luật{" "}
                      {ctx.industry === "tpbvsk" ? "TPBVSK / Vitamin" : "Mỹ phẩm"}.
                    </p>
                  </div>

                  {checkerDraft.trim() ? (
                    <span
                      className={cn(
                        "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11.5px] font-semibold",
                        liveScan.canSendSafely
                          ? "border-success/40 bg-success/15 text-success"
                          : "border-danger/50 bg-danger/15 text-danger",
                      )}
                    >
                      {liveScan.canSendSafely ? (
                        <>
                          <CheckCircle2 size={13} />
                          SẠCH LUẬT · AN TOÀN GỬI
                        </>
                      ) : (
                        <>
                          <ShieldAlert size={13} />
                          CHẶN GỬI ({liveScan.violations.length} CẢNH BÁO)
                        </>
                      )}
                    </span>
                  ) : null}
                </div>

                <textarea
                  rows={7}
                  aria-label="Khung kiểm duyệt tin nhắn CSKH"
                  value={checkerDraft}
                  onChange={(e) => setCheckerDraft(e.target.value)}
                  placeholder={`Gõ hoặc dán câu trả lời cho khách của ${ctx.brandLabel} vào đây để kiểm tra từ cấm, SĐT, Zalo, chuyển khoản riêng...`}
                  className="w-full rounded-xl border border-hairline/60 bg-inset p-3.5 text-[13px] leading-relaxed text-ink outline-none focus:border-accent"
                />

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    {ctx.mandatoryTpbvskDisclaimer && (
                      <button
                        type="button"
                        onClick={() => setCheckerDraft((cur) => appendTpbvskDisclaimer(cur))}
                        className="inline-flex h-8 items-center gap-1.5 rounded-full border border-warning/50 bg-warning/15 px-3 text-[12px] font-semibold text-warning hover:opacity-90"
                      >
                        <Plus size={13} />
                        Chèn câu khuyến cáo TPBVSK
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={handleAiRewriteCleanGuardrail}
                      className="inline-flex h-8 items-center gap-1.5 rounded-full bg-accent px-3.5 text-[12px] font-semibold text-accent-ink hover:opacity-90"
                    >
                      <Sparkles size={13} />
                      Nhờ AI viết lại sạch luật
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setCheckerDraft("")}
                      className="inline-flex h-8 items-center rounded-full border border-hairline/50 bg-raised px-3 text-[12px] text-ink-secondary hover:bg-raised-hover hover:text-ink"
                    >
                      Xóa trắng
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleCopySafeText(checkerDraft)}
                      className="inline-flex h-8 items-center gap-1.5 rounded-full bg-success px-3.5 text-[12px] font-semibold text-success-ink hover:opacity-90"
                    >
                      <ClipboardCopy size={13} />
                      Sao chép câu trả lời (0 token)
                    </button>
                  </div>
                </div>

                {checkerDraft.trim() === "" ? (
                  <div className="rounded-xl border border-hairline/40 bg-inset/40 p-3.5 text-[12px] text-ink-secondary">
                    Chọn một mẫu câu bên phải hoặc gõ nội dung bất kỳ vào ô trên để hệ thống kiểm tra tức thì.
                  </div>
                ) : liveScan.violations.length === 0 ? (
                  <div className="flex items-center gap-2.5 rounded-xl border border-success/30 bg-success/10 p-3.5 text-[12.5px] text-success">
                    <CheckCircle2 size={16} className="shrink-0" />
                    <span>
                      Tin nhắn đạt chuẩn 100%: Không chứa dữ liệu VÙNG B (SĐT, Zalo, STK, sàn đối thủ) và tuân thủ đúng quy định pháp lý{" "}
                      {ctx.industry === "tpbvsk" ? "TPBVSK" : "Mỹ phẩm"}.
                    </span>
                  </div>
                ) : (
                  <div className="space-y-2">
                    {liveScan.violations.map((v) => (
                      <div
                        key={v.id}
                        className={cn(
                          "rounded-xl border p-3 text-[12px] space-y-1",
                          v.severity === "block"
                            ? "border-danger/50 bg-danger/10 text-danger"
                            : "border-warning/50 bg-warning/10 text-warning",
                        )}
                      >
                        <div className="flex items-center justify-between gap-2 font-semibold">
                          <span>{v.reason}</span>
                          <span className="rounded bg-card px-2 py-0.5 font-mono text-[11px] text-ink">
                            Phát hiện: &ldquo;{v.matchedText}&rdquo;
                          </span>
                        </div>
                        <div className="text-ink-secondary">
                          <strong className="text-ink">Cách sửa an toàn: </strong>
                          {v.safeSuggestion}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              <section className="rounded-2xl border border-hairline/50 bg-card p-4 space-y-3.5 lg:col-span-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-[14px] font-semibold text-ink">
                      Thư Viện Mẫu Trả Lời Nhanh ({studio.quickReplies.length})
                    </h2>
                    <p className="text-[12px] text-ink-secondary">
                      Bộ mẫu chuẩn sổ tay {ctx.brandDisplayName} — 1 chạm đưa vào khung hoặc copy ngay.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setAddingTemplate((v) => !v)}
                    className="inline-flex h-8 items-center gap-1 rounded-full border border-hairline/50 bg-raised px-3 text-[12px] font-medium text-ink hover:bg-raised-hover"
                  >
                    <Plus size={13} />
                    Thêm mẫu
                  </button>
                </div>

                {addingTemplate && (
                  <div className="space-y-2 rounded-xl border border-hairline/50 bg-inset/70 p-3">
                    <input
                      type="text"
                      placeholder="Tiêu đề mẫu câu (vd: Báo hết quà tặng kèm)"
                      value={newTemplate.title}
                      onChange={(e) => setNewTemplate({ ...newTemplate, title: e.target.value })}
                      className={fieldCls}
                    />
                    <input
                      type="text"
                      placeholder="Tình huống áp dụng"
                      value={newTemplate.scenario}
                      onChange={(e) => setNewTemplate({ ...newTemplate, scenario: e.target.value })}
                      className={fieldCls}
                    />
                    <textarea
                      rows={3}
                      placeholder="Nội dung câu trả lời sạch luật..."
                      value={newTemplate.content}
                      onChange={(e) => setNewTemplate({ ...newTemplate, content: e.target.value })}
                      className="w-full rounded-lg border border-hairline/60 bg-card p-2.5 text-[12.5px] text-ink outline-none focus:border-accent"
                    />
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={handleAddQuickReply}
                        className="h-8 flex-1 rounded-lg bg-success px-3 text-[12px] font-semibold text-success-ink"
                      >
                        Kiểm duyệt & Lưu mẫu
                      </button>
                      <button
                        type="button"
                        onClick={() => setAddingTemplate(false)}
                        className="h-8 rounded-lg border border-hairline/50 bg-card px-3 text-[12px] text-ink-secondary"
                      >
                        Hủy
                      </button>
                    </div>
                  </div>
                )}

                <div className="space-y-2.5">
                  {studio.quickReplies.map((qr) => (
                    <div
                      key={qr.id}
                      className="rounded-xl border border-hairline/50 bg-inset/40 p-3 space-y-2"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="text-[12.5px] font-semibold text-ink">{qr.title}</div>
                          <div className="text-[11px] text-ink-tertiary">{qr.scenario}</div>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleRemoveQuickReply(qr.id)}
                          title="Xóa mẫu này"
                          className="rounded p-1 text-ink-tertiary hover:bg-raised hover:text-danger"
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                      <p className="text-[12px] leading-relaxed text-ink-secondary">{qr.content}</p>
                      <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                        <button
                          type="button"
                          onClick={() => setCheckerDraft(qr.content)}
                          className="inline-flex h-7 items-center gap-1 rounded-full border border-hairline/50 bg-card px-2.5 text-[11px] font-medium text-ink hover:bg-raised"
                        >
                          Đưa vào khung soạn
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleCopySafeText(qr.content)}
                          className="inline-flex h-7 items-center gap-1 rounded-full bg-success/15 px-2.5 text-[11px] font-semibold text-success hover:bg-success/25"
                        >
                          <ClipboardCopy size={10} />
                          Copy nhanh
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            </div>
          )}

          {view === "playbook" && (
            <div className="flex flex-col gap-4">
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
                <section className="rounded-2xl border border-hairline/50 bg-card p-4 space-y-3 lg:col-span-5">
                  <h2 className="text-[14px] font-semibold text-ink">{ctx.screeningTitle}</h2>
                  <div className="space-y-2">
                    {ctx.screeningQuestions.map((q) => (
                      <div
                        key={q}
                        className="rounded-xl border border-hairline/40 bg-inset/50 p-3 text-[12.5px] leading-relaxed text-ink"
                      >
                        {q}
                      </div>
                    ))}
                  </div>
                </section>

                <section className="rounded-2xl border border-hairline/50 bg-card p-4 space-y-3 lg:col-span-7">
                  <h2 className="text-[14px] font-semibold text-ink">{ctx.counselingGuideTitle}</h2>
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    {ctx.counselingGuideSteps.map((step) => (
                      <div
                        key={step.label}
                        className="rounded-xl border border-hairline/40 bg-inset/40 p-3 space-y-1"
                      >
                        <div className="text-[12.5px] font-semibold text-ink">{step.label}</div>
                        <p className="text-[12px] leading-relaxed text-ink-secondary">{step.detail}</p>
                      </div>
                    ))}
                  </div>
                </section>
              </div>

              <section className="rounded-2xl border border-hairline/50 bg-card p-4 space-y-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-[14px] font-semibold text-ink">
                      Cấu Hình Ca Trực, Chỉ Số Phản Hồi Chat (SLA) & Rào Chắn Khóa Cứng
                    </h2>
                    <p className="text-[12px] text-ink-secondary">
                      Lưu đồng bộ vào {CSKH_MEMORY_PATH} để Bot CSKH đọc trước mỗi ca quét 3h/lần và liên thông sang {ctx.reportBotMention} cuối ngày.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleResetDefaults}
                    className="inline-flex h-8 items-center gap-1.5 rounded-full border border-hairline/50 bg-raised px-3 text-[12px] font-medium text-ink-secondary hover:bg-raised-hover hover:text-ink"
                  >
                    <RotateCcw size={13} />
                    Khôi phục mặc định
                  </button>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <label className="block min-w-0">
                    <span className="mb-1 block text-[12px] text-ink-secondary">Giờ trực CSKH của gian hàng</span>
                    <input
                      type="text"
                      value={studio.sla.workingHours}
                      onChange={(e) => patchSla({ workingHours: e.target.value })}
                      className={fieldCls}
                    />
                  </label>
                  <label className="block min-w-0">
                    <span className="mb-1 block text-[12px] text-ink-secondary">Khung giờ dọn sạch hộp thư</span>
                    <input
                      type="text"
                      value={studio.sla.sweepTimes}
                      onChange={(e) => patchSla({ sweepTimes: e.target.value })}
                      className={fieldCls}
                    />
                  </label>
                  <label className="block min-w-0">
                    <span className="mb-1 block text-[12px] text-ink-secondary">Tỷ lệ phản hồi Chat hiện tại (%)</span>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={studio.sla.currentChatResponsePct ?? ""}
                      placeholder={studio.sla.lastKnownChatResponsePct != null ? String(studio.sla.lastKnownChatResponsePct) : "Chưa đo"}
                      onChange={(e) =>
                        patchSla({ currentChatResponsePct: Math.min(100, parseNum(e.target.value)) })
                      }
                      className={cn(fieldCls, "font-mono tabular-nums")}
                    />
                  </label>
                  <label className="block min-w-0">
                    <span className="mb-1 block text-[12px] text-ink-secondary">Mục tiêu SLA tối thiểu (%)</span>
                    <input
                      type="number"
                      min={50}
                      max={100}
                      value={studio.sla.slaTargetPct}
                      onChange={(e) =>
                        patchSla({ slaTargetPct: Math.min(100, Math.max(50, parseNum(e.target.value, 90))) })
                      }
                      className={cn(fieldCls, "font-mono tabular-nums")}
                    />
                  </label>
                </div>

                <label className="block">
                  <span className="mb-1 block text-[12px] text-ink-secondary">
                    Ghi chú bàn giao ca trực / Lưu ý riêng của chủ shop cho Bot CSKH
                  </span>
                  <input
                    type="text"
                    value={studio.sla.handoverNote}
                    onChange={(e) => patchSla({ handoverNote: e.target.value })}
                    className={fieldCls}
                  />
                </label>

                <div className="rounded-xl border border-warning/40 bg-warning/10 p-3.5 text-[12px] leading-relaxed text-ink">
                  <div className="mb-1 flex items-center gap-1.5 font-semibold text-warning">
                    <ShieldAlert size={14} />
                    Rào Chắn Pháp Lý Ngành Hàng & Tường Lửa Vùng B (Khóa Cứng Bảo Vệ Gian Hàng)
                  </div>
                  <p className="text-ink-secondary">{ctx.lockedLegalFirewallSummary}</p>
                </div>
              </section>
            </div>
          )}
        </div>
      </div>
    </main>
  );
}
