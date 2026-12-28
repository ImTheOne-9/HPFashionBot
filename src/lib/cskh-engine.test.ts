import { describe, expect, it } from "vitest";
import {
  appendTpbvskDisclaimer,
  createDefaultCskhStudioState,
  detectCskhBotContext,
  detectCustomerInquiryPriority,
  formatTicketTimestamp,
  MANDATORY_TPBVSK_DISCLAIMER,
  parseCskhMemoryDoc,
  scanCskhMessageGuardrails,
  serializeCskhMemoryDoc,
  sortTicketsForDisplay,
} from "./cskh-engine";

describe("cskh-engine", () => {
  it("defaults to fashion industry for HPFashionBot while supporting cosmetics and TPBVSK guardrails when configured", () => {
    const fashionShopee = detectCskhBotContext({
      name: "Bộ Phận CSKH Shopee",
      title: "Chăm Sóc Khách Hàng Gian Hàng Thời Trang",
    });
    expect(fashionShopee.platform).toBe("shopee");
    expect(fashionShopee.industry).toBe("fashion");
    expect(fashionShopee.defaultSlaTargetPct).toBe(90);
    expect(fashionShopee.headerTitle).toContain("Thời Trang");
    expect(fashionShopee.slaWindowLabel).toContain("Shopee");
    expect(fashionShopee.p0Hint).not.toContain("Kích ứng");
    expect(fashionShopee.p1Hint).not.toContain("Bầu");
    expect(fashionShopee.warehouseBotMention).toBe("Bộ phận Kho Vận Shopee");
    expect(fashionShopee.mandatoryTpbvskDisclaimer).toBeNull();

    const initialFashion = createDefaultCskhStudioState({ name: "Bộ Phận CSKH Shopee" });
    expect(initialFashion.tickets).toEqual([]);
    expect(initialFashion.reviews).toEqual([]);

    const ttCosmetics = detectCskhBotContext({
      name: "CSKH · TikTok Shop",
      title: "CSKH & Tư Vấn Mỹ Phẩm TikTok Shop",
    });
    expect(ttCosmetics.platform).toBe("tiktok");
    expect(ttCosmetics.industry).toBe("cosmetics");
    expect(ttCosmetics.defaultSlaTargetPct).toBe(95);
    expect(ttCosmetics.warehouseBotMention).toBe("Bộ phận Kho Vận TikTok");

    const spCosmetics = detectCskhBotContext({
      name: "CSKH · Shopee",
      title: "CSKH & Tư Vấn Mỹ Phẩm Shopee",
    });
    expect(spCosmetics.platform).toBe("shopee");
    expect(spCosmetics.slaWindowLabel).toContain("Shopee");
    expect(spCosmetics.platformHealthBadge).toContain("Shopee");

    const spTpbvsk = detectCskhBotContext({
      name: "CSKH · Shopee",
      title: "CSKH & Tư Vấn TPBVSK Shopee",
    });
    expect(spTpbvsk.platform).toBe("shopee");
    expect(spTpbvsk.industry).toBe("tpbvsk");
    expect(spTpbvsk.defaultSlaTargetPct).toBe(90);
    expect(spTpbvsk.mandatoryTpbvskDisclaimer).toBe(MANDATORY_TPBVSK_DISCLAIMER);

    const shopeeSafeText =
      "Dạ Anh/Chị nhắn ngay tại Shopee Chat để nhận ưu đãi Shopee Voucher và Shopee Xu chính hãng ạ!";
    expect(scanCskhMessageGuardrails(shopeeSafeText, fashionShopee).clean).toBe(true);

    const shopeeRivalText = "Dạ bên TikTok Shop của shop đang có livestream rẻ hơn đó ạ.";
    const rivalOnShopee = scanCskhMessageGuardrails(shopeeRivalText, fashionShopee);
    expect(rivalOnShopee.canSendSafely).toBe(false);
    expect(rivalOnShopee.violations.some((v) => v.id === "zone_b_rival_platform")).toBe(true);

    const rivalOnTikTok = scanCskhMessageGuardrails(
      "Anh chị qua Shopee đặt cho nhanh nhé",
      ttCosmetics,
    );
    expect(rivalOnTikTok.canSendSafely).toBe(false);
    expect(rivalOnTikTok.violations.some((v) => v.id === "zone_b_rival_platform")).toBe(true);
  });

  it("enforces Zone B phone/Zalo/off-payment blocks, cosmetics anti-medical claims, and TPBVSK disclaimer", () => {
    const ttCosmetics = detectCskhBotContext({
      name: "CSKH · TikTok",
      soul: "Tư vấn mỹ phẩm skincare",
    });
    const badCosmetics =
      "Serum này đặc trị nám vĩnh viễn và trắng cấp tốc, kết bạn Zalo 0912.345.678 hoặc chuyển khoản riêng nhé!";
    const scanCos = scanCskhMessageGuardrails(badCosmetics, ttCosmetics);
    expect(scanCos.canSendSafely).toBe(false);
    const ids = scanCos.violations.map((v) => v.id);
    expect(ids).toContain("zone_b_phone");
    expect(ids).toContain("zone_b_external_channel");
    expect(ids).toContain("zone_b_off_payment");
    expect(ids).toContain("cos_medical_claim");
    expect(ids).toContain("cos_instant_bleach");

    const ttTpbvsk = detectCskhBotContext({
      name: "CSKH · TikTok",
      soul: "Tư vấn TPBVSK",
    });
    const missingDisclaimerMsg =
      "Sản phẩm hỗ trợ tăng cường đề kháng hằng ngày cho người lớn.";
    const scanMissing = scanCskhMessageGuardrails(missingDisclaimerMsg, ttTpbvsk);
    expect(scanMissing.missingTpbvskDisclaimer).toBe(true);
    expect(scanMissing.canSendSafely).toBe(false);

    const fixedMsg = appendTpbvskDisclaimer(missingDisclaimerMsg);
    const scanFixed = scanCskhMessageGuardrails(fixedMsg, ttTpbvsk);
    expect(scanFixed.clean).toBe(true);
    expect(scanFixed.canSendSafely).toBe(true);

    const dangerousDose = appendTpbvskDisclaimer(
      "Quên uống thì hôm nay anh chị uống gấp đôi liều và bỏ thuốc tây đi nhé.",
    );
    const scanDose = scanCskhMessageGuardrails(dangerousDose, ttTpbvsk);
    expect(scanDose.canSendSafely).toBe(false);
    expect(scanDose.violations.map((v) => v.id)).toContain("tpbvsk_replace_drug");
    expect(scanDose.violations.map((v) => v.id)).toContain("tpbvsk_double_dose");

    const safeNegatedAdvice =
      "Nếu quên 1 lần thì bỏ qua, tuyệt đối không uống gấp đôi để bù liều và sản phẩm không thay thế thuốc bác sĩ kê ạ!";
    expect(scanCskhMessageGuardrails(safeNegatedAdvice, ttTpbvsk).clean).toBe(true);
  });

  it("triages customer inquiries into P0/P1/P2 and round-trips memory/cskh-studio.md cleanly", () => {
    expect(
      detectCustomerInquiryPriority("Shop lừa đảo giao hàng giả mình sẽ báo công an", "general")
        .priority,
    ).toBe("P0");
    expect(
      detectCustomerInquiryPriority("Thoa kem xong bị đỏ rát ngứa hai bên má", "cosmetics").priority,
    ).toBe("P0");
    expect(
      detectCustomerInquiryPriority("Uống xong bị sưng môi khó thở quá", "tpbvsk").priority,
    ).toBe("P0");
    expect(
      detectCustomerInquiryPriority("Mình đang mang thai 4 tháng uống được không", "tpbvsk")
        .priority,
    ).toBe("P1");
    expect(
      detectCustomerInquiryPriority("Hộp giao tới bị rách seal vỡ lọ rồi shop", "general")
        .priority,
    ).toBe("P1");

    expect(
      detectCustomerInquiryPriority("Shop gửi nhầm size M sang L mình muốn đổi size", "fashion")
        .priority,
    ).toBe("P1");

    const meta = { name: "CSKH · Shopee", title: "CSKH & Đánh Giá Shopee" };
    const initial = createDefaultCskhStudioState(meta);
    initial.sla.currentChatResponsePct = 94;
    initial.tickets.push({
      id: "tkt-hp-1",
      priority: "P2",
      orderCode: "CHƯA CÓ MÃ ĐƠN",
      customerName: "hanongqua",
      category: "consult_p2",
      customerMessage: "2xl knao về hàng ạ",
      safeDraftReply: "Dạ mẫu VD901 size 2XL màu trắng dự kiến cuối tuần về hàng ạ.",
      status: "open",
      productCode: "VD901",
      productName: "Áo trễ vai VD901",
      productVariant: "Trắng · 2XL",
      productPrice: "189.000đ",
      stockSizeNote: "2XL Trắng: 0 · XL Trắng: 6",
      recentMessages: [
        { sender: "customer", kind: "product", text: "Đang xem Áo VD901", time: "08:14" },
        { sender: "customer", text: "2xl knao về hàng ạ", time: "08:15" },
      ],
    });
    const md = serializeCskhMemoryDoc(meta.name, initial, meta);
    expect(md).toContain("Hiện đạt 94%");
    const parsed = parseCskhMemoryDoc(md, meta);
    expect(parsed?.sla.currentChatResponsePct).toBe(94);
    expect(parsed?.tickets.length).toBe(1);
    expect(parsed?.tickets[0]?.productCode).toBe("VD901");
    expect(parsed?.tickets[0]?.recentMessages).toHaveLength(2);

    const legacyMd = [
      "```json",
      JSON.stringify({
        version: 1,
        sla: { currentChatResponsePct: null, lastKnownChatResponsePct: 99.71, lastKnownChatResponseDate: "2026-12-19" },
        tickets: [
          { id: "legacy-1", customerName: "khach_cu", status: "not_in_current_queue", receivedAt: "2026-12-18T23:16:00+07:00" },
          { id: "legacy-2", customerName: "khach_replied", status: "replied", receivedAt: "2026-12-19T17:09:00+07:00" },
          { id: "new-1", customerName: "_baoz.hanie_", status: "open", productCode: "HP50", productPrice: 119000, receivedAt: "2026-12-28T08:44:00+07:00" },
        ],
        reviews: [{ id: "rev-1" }],
        quickReplies: [],
      }),
      "```",
    ].join("\n");
    const parsedLegacy = parseCskhMemoryDoc(legacyMd, meta);
    expect(parsedLegacy?.sla.currentChatResponsePct).toBeNull();
    expect(parsedLegacy?.tickets[0]?.orderCode).toBe("");
    expect(parsedLegacy?.tickets[0]?.status).toBe("resolved");
    expect(parsedLegacy?.tickets[1]?.status).toBe("resolved");
    expect(parsedLegacy?.tickets[2]?.productPrice).toBe("119.000đ");
    expect(formatTicketTimestamp(parsedLegacy?.tickets[2]?.lastMessageAt)).toBe("08:44 · 28/12");
    const sorted = sortTicketsForDisplay(parsedLegacy?.tickets ?? []);
    expect(sorted[0]?.customerName).toBe("_baoz.hanie_");
    expect(parsedLegacy?.reviews[0]?.orderCode).toBe("");
  });
});
