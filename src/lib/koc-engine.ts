import { formatVnd } from "./pricing-engine";

export type KocPlatform = "tiktok" | "shopee";
export type KocIndustry = "fashion" | "general" | "cosmetics" | "tpbvsk";

export type KocStage =
  | "pending"
  | "approved"
  | "invited"
  | "sample_sent"
  | "overdue"
  | "live";

export interface KocCampaignSku {
  id: string;
  demo?: boolean;
  name: string;
  listPrice: number;
  openCommissionPct: number;
  targetCommissionPct: number;
  maxSafeCommissionPct: number;
  freeSampleEnabled: boolean;
  usp: string;
}

export interface KocCandidate {
  id: string;
  demo?: boolean;
  name: string;
  handle: string;
  followers: number;
  gmv30d: number;
  clipReturnRatePct: number;
  niche: string;
  skuName: string;
  commissionPct: number;
  askSample: boolean;
  stage: KocStage;
  statusNote: string;
  sparkOrSubId: string;
}

export interface KocHuntCriteria {
  minFollowers: number;
  minGmv30d: number;
  minClipReturnRatePct: number;
  weeklySampleCap: number;
  targetNiche: string;
}

export interface KocOutreachTemplates {
  firstInvite: string;
  followup48h: string;
  sampleConfirm: string;
  briefHooks: string;
  legalGuardrail: string;
  customLegalNote?: string;
}

export interface KocStudioState {
  version: 2;
  skus: KocCampaignSku[];
  criteria: KocHuntCriteria;
  templates: KocOutreachTemplates;
  kocs: KocCandidate[];
}

export interface KocBotContext {
  platform: KocPlatform;
  industry: KocIndustry;
  brandLabel: string;
  adsBotMention: string | null;
  lockedLegalFirewall: string;
  headerTitle: string;
  headerSubtitle: string;
  openColLabel: string;
  targetColLabel: string;
  sparkColLabel: string;
}

const STORAGE_PREFIX = "bigman_koc_studio_v3:";
export const KOC_MEMORY_PATH = "memory/koc-studio.md";

const FASHION_FIREWALL =
  "QUY TẮC AFFILIATE THỜI TRANG HP FASHION & VÙNG B SÀN (KHÓA CỨNG): Giới thiệu đúng chất vải, form dáng & bảng size thực tế, không dùng video dính logo/watermark nền tảng đối thủ và cấm chèn SĐT/Zalo/QR/link kéo khách giao dịch ngoài sàn.";

const COSMETICS_FIREWALL =
  "LUẬT MỸ PHẨM & SÀN (KHÓA CỨNG): Cấm tuyệt đối trong lời thoại, caption & chữ trên video: đặc trị, chữa khỏi, hết sạch mụn/nám 100%, trắng bật tông cấp tốc, thay thế liệu trình y khoa, quay vùng da tổn thương hở hoặc ghép ảnh Before-After phóng đại. Cấm kéo khách sang Zalo/SĐT/link ngoài sàn.";

const TPBVSK_TIKTOK_FIREWALL =
  'LUẬT TPBVSK & SÀN (KHÓA CỨNG): Bắt buộc chèn rõ câu: "Thực phẩm này không phải là thuốc và không có tác dụng thay thế thuốc chữa bệnh." Cấm nói đặc trị/chữa khỏi bệnh, thay thuốc kê đơn, mặc áo blouse giả danh bác sĩ/dược sĩ hoặc kéo khách ra Zalo/SĐT ngoài sàn.';

const TPBVSK_SHOPEE_FIREWALL =
  'LUẬT TPBVSK & SHOPEE (KHÓA CỨNG): Bắt buộc chèn rõ câu: "Thực phẩm này không phải là thuốc và không có tác dụng thay thế thuốc chữa bệnh." Cấm nói chữa bệnh, thay thuốc bác sĩ, giả danh y tế, đăng video dính logo sàn khác hoặc kéo khách giao dịch ngoài Shopee.';

export function buildEffectiveLegalGuardrail(
  ctx: Pick<KocBotContext, "lockedLegalFirewall">,
  customLegalNote?: string,
): string {
  const extra = customLegalNote?.trim();
  return extra
    ? `${ctx.lockedLegalFirewall} Lưu ý riêng của shop: ${extra}`
    : ctx.lockedLegalFirewall;
}

export function detectKocBotContext(botMeta: {
  name?: string;
  title?: string;
  soul?: string;
}): KocBotContext {
  const nameAndTitle = `${botMeta.name ?? ""} ${botMeta.title ?? ""}`.toLowerCase();
  const fullText = `${nameAndTitle} ${botMeta.soul ?? ""}`.toLowerCase();
  const platform: KocPlatform = nameAndTitle.includes("shopee") ? "shopee" : "tiktok";
  const isTpbvsk =
    fullText.includes("tpbvsk") ||
    fullText.includes("thực phẩm bảo vệ sức khỏe") ||
    fullText.includes("thực phẩm chức năng") ||
    fullText.includes("vitamin");
  const isCosmetics =
    !isTpbvsk &&
    (fullText.includes("mỹ phẩm") ||
      fullText.includes("cosmetics") ||
      fullText.includes("skincare") ||
      fullText.includes("dưỡng da"));

  const industry: KocIndustry = isTpbvsk ? "tpbvsk" : isCosmetics ? "cosmetics" : "fashion";
  const brandLabel =
    industry === "fashion"
      ? platform === "shopee"
        ? "Shopee AMS · Thời trang"
        : "TikTok KOC · Thời trang"
      : platform === "shopee"
        ? "Shopee AMS"
        : "TikTok Shop";
  const adsBotMention: string | null =
    platform === "shopee" ? "Bộ phận Quảng Cáo Shopee" : "Bộ phận Quảng Cáo TikTok";
  const lockedLegalFirewall = isTpbvsk
    ? platform === "shopee"
      ? TPBVSK_SHOPEE_FIREWALL
      : TPBVSK_TIKTOK_FIREWALL
    : isCosmetics
      ? COSMETICS_FIREWALL
      : FASHION_FIREWALL;

  if (platform === "shopee") {
    return {
      platform: "shopee",
      industry,
      brandLabel,
      adsBotMention,
      lockedLegalFirewall,
      headerTitle:
        industry === "fashion"
          ? "Quản Trị Booking KOC & Affiliate Thời Trang Shopee (AMS)"
          : "Quản Trị KOC & Tiếp Thị Liên Kết Shopee (AMS)",
      headerSubtitle:
        industry === "fashion"
          ? "Quản lý Hoa hồng Xtra theo mã mẫu HP Fashion, theo dõi gửi mẫu theo size chống bùng bài, gắn Sub_ID & duyệt brief phối đồ."
          : "Quản lý Hoa hồng Shopee AMS & Hoa hồng Xtra, duyệt mẫu chống bùng bài, gắn Sub_ID và kiểm duyệt Brief.",
      openColLabel: "Mở toàn shop (AMS)",
      targetColLabel: "Hoa hồng Xtra (SKU)",
      sparkColLabel: "Link Video / Sub_ID",
    };
  }

  return {
    platform: "tiktok",
    industry,
    brandLabel,
    adsBotMention,
    lockedLegalFirewall,
    headerTitle:
      industry === "fashion"
        ? "Quản Trị Booking KOC & Affiliate Thời Trang TikTok Shop"
        : "Quản Trị KOC & Affiliate TikTok Shop",
    headerSubtitle:
      industry === "fashion"
        ? "Lọc Creator thời trang ra đơn thật, quản lý gửi mẫu thử theo Mã mẫu + Size chống bùng clip, hoa hồng Target & thu mã Spark Ads."
        : "Lọc Creator ra đơn thật, quản lý hoa hồng Open/Target Collaboration, kiểm soát mẫu Free chống bùng clip & thu mã Spark Ads.",
    openColLabel: "HH Mở (Open)",
    targetColLabel: "HH Mời riêng (Target)",
    sparkColLabel: "Mã Spark Ads",
  };
}

export function createDefaultKocStudioState(botMeta: {
  name?: string;
  title?: string;
  soul?: string;
}): KocStudioState {
  const ctx = detectKocBotContext(botMeta);

  if (ctx.platform === "shopee") {
    return {
      version: 2,
      skus: [],
      criteria: {
        minFollowers: 8_000,
        minGmv30d: 25_000_000,
        minClipReturnRatePct: 75,
        weeklySampleCap: 8,
        targetNiche: "Thời trang nữ · Phối đồ Shopee Video · Review form dáng & chất vải",
      },
      templates: {
        firstInvite:
          "Chào bạn, gian hàng chính hãng HP Fashion trên Shopee đang mở chiến dịch Hoa hồng Xtra kèm mã Voucher độc quyền cho người xem của kênh bạn. Mời bạn chọn mã mẫu + size nhận thử trải nghiệm và gắn giỏ Shopee Video / link Bio nhé!",
        followup48h:
          "Chào bạn, các mẫu đầm/áo mới của HP Fashion đang có tỷ lệ chuyển đổi rất tốt trên Shopee Video. Nếu bạn tham gia đợt này nhắn mình mã mẫu + size để cài Hoa hồng Xtra và lên đơn mẫu ngay nhé!",
        sampleConfirm:
          "Shop đã lên đơn gửi mẫu thời trang đúng size kèm link Hoa hồng Xtra cho kênh bạn. Khi đăng Shopee Video bạn nhớ dùng file gốc không dính logo sàn khác để được đẩy đề xuất tối đa nha!",
        briefHooks:
          "1. 3 giây đầu: Quay lên dáng thực tế, cận chất vải và đường may chuẩn form của mẫu.\n2. Gợi ý 2 cách phối đồ đi làm/đi chơi + nêu chiều cao/cân nặng mặc size nào cho người xem dễ chọn.\n3. Gắn đúng giỏ cam & link Sub_ID để hệ thống ghi nhận đầy đủ đơn hàng và hoa hồng.",
        legalGuardrail: ctx.lockedLegalFirewall,
        customLegalNote: "",
      },
      kocs: [],
    };
  }

  return {
    version: 2,
    skus: [],
    criteria: {
      minFollowers: 10_000,
      minGmv30d: 30_000_000,
      minClipReturnRatePct: 75,
      weeklySampleCap: 10,
      targetNiche: "Thời trang nữ · Phối đồ · Review form dáng & chất liệu",
    },
    templates: {
      firstInvite:
        "Chào bạn, gian hàng chính hãng HP Fashion rất thích phong cách phối đồ và review tự nhiên của kênh bạn. Mời bạn hợp tác Target Collaboration hoa hồng ưu đãi, hỗ trợ gửi mẫu thời trang đúng size và bơm Spark Ads kéo view cho clip tốt!",
      followup48h:
        "Chào bạn, các mẫu áo/đầm chủ lực của HP Fashion đang có tỷ lệ nổ đơn rất tốt tuần này. Nếu bạn muốn trải nghiệm mẫu Free thì xác nhận thư mời Target và nhắn shop size mặc vừa để duyệt gửi mẫu ngay nhé!",
      sampleConfirm:
        "Shop đã duyệt đơn mẫu Free đúng size trên TikTok Affiliate Center cho bạn rồi nhé. Mình gửi kèm 3 gợi ý góc quay tôn dáng & phối đồ dễ lên xu hướng, hẹn xem video của bạn sau 5 ngày nhận mẫu nha!",
      briefHooks:
        "1. 3 giây đầu (Hook): Quay toàn thân lên form dáng tôn eo/che khuyết điểm, sau đó quay cận chất vải.\n2. Chia sẻ rõ chiều cao, cân nặng, số đo đang mặc size nào để khách xem dễ chốt size.\n3. Thỏa thuận cấp mã Spark Ads 30–60 ngày cho gian hàng khi video đạt tín hiệu ra đơn tốt.",
      legalGuardrail: ctx.lockedLegalFirewall,
      customLegalNote: "",
    },
    kocs: [],
  };
}

function normalizeState(
  parsed: Partial<KocStudioState> | null | undefined,
  fallback: KocStudioState,
  ctx: Pick<KocBotContext, "lockedLegalFirewall">,
): KocStudioState | null {
  if (!parsed || parsed.version !== 2 || !Array.isArray(parsed.kocs) || !Array.isArray(parsed.skus)) {
    return null;
  }
  const customLegalNote = parsed.templates?.customLegalNote ?? "";
  const mergedTemplates: KocOutreachTemplates = {
    ...fallback.templates,
    ...parsed.templates,
    customLegalNote,
    legalGuardrail: buildEffectiveLegalGuardrail(ctx, customLegalNote),
  };
  return {
    version: 2,
    skus: parsed.skus,
    criteria: { ...fallback.criteria, ...parsed.criteria },
    templates: mergedTemplates,
    kocs: parsed.kocs,
  };
}

export function readLocalKocStudioState(
  botId: string,
  botMeta: { name?: string; title?: string; soul?: string },
): KocStudioState {
  const ctx = detectKocBotContext(botMeta);
  const fallback = createDefaultKocStudioState(botMeta);
  try {
    const raw = localStorage.getItem(`${STORAGE_PREFIX}${botId}`);
    if (!raw) return fallback;
    return normalizeState(JSON.parse(raw) as Partial<KocStudioState>, fallback, ctx) ?? fallback;
  } catch {
    return fallback;
  }
}

export function writeLocalKocStudioState(botId: string, state: KocStudioState): void {
  try {
    localStorage.setItem(`${STORAGE_PREFIX}${botId}`, JSON.stringify(state));
  } catch {}
}

export function serializeKocMemoryDoc(botName: string, state: KocStudioState): string {
  const pending = state.kocs.filter((k) => k.stage === "pending").length;
  const approved = state.kocs.filter((k) => k.stage === "approved").length;
  const overdue = state.kocs.filter((k) => k.stage === "overdue").length;
  const live = state.kocs.filter((k) => k.stage === "live").length;
  const skuSummary =
    state.skus.length === 0
      ? "Chưa nạp SKU thật (cần đồng bộ từ gian hàng hoặc thêm SKU)"
      : state.skus
          .map(
            (s) =>
              `${s.name}${s.demo ? " [Mẫu]" : ""} (${formatVnd(s.listPrice)}, Mở ${s.openCommissionPct}%, Target/Xtra ${s.targetCommissionPct}%)`,
          )
          .join("; ");

  return [
    "---",
    `title: Dữ liệu Bảng Book KOC — ${botName}`,
    "aliases: [koc studio, book koc, hoa hồng affiliate, mẫu thử free, phễu koc, spark ads]",
    "---",
    "",
    `- Sản phẩm chiến dịch (${state.skus.length} SKU): ${skuSummary}`,
    `- Tiêu chí lọc KOC tự động: Follow >= ${state.criteria.minFollowers.toLocaleString("vi-VN")}, GMV 30 ngày >= ${formatVnd(state.criteria.minGmv30d)}, Tỷ lệ trả clip >= ${state.criteria.minClipReturnRatePct}%, Trần ${state.criteria.weeklySampleCap} mẫu/tuần`,
    `- Rào chắn pháp lý: ${state.templates.legalGuardrail}`,
    `- Tổng phễu KOC (${state.kocs.length} kênh): Chờ duyệt ${pending} · Đã duyệt ${approved} · Quá hạn clip ${overdue} · Đã lên video ${live}`,
    "",
    "```json",
    JSON.stringify(state, null, 2),
    "```",
    "",
  ].join("\n");
}

export function parseKocMemoryDoc(
  markdown: string,
  botMeta: { name?: string; title?: string; soul?: string },
): KocStudioState | null {
  const match = /```json\s*([\s\S]*?)```/.exec(markdown);
  if (!match?.[1]) return null;
  try {
    const ctx = detectKocBotContext(botMeta);
    const fallback = createDefaultKocStudioState(botMeta);
    return normalizeState(JSON.parse(match[1]) as Partial<KocStudioState>, fallback, ctx);
  } catch {
    return null;
  }
}
