/**
 * @file services.Email.js
 * @description Service chuyên trách việc soạn và gửi email đến người dùng.
 * Tập trung tất cả logic email vào một nơi giúp dễ dàng quản lý mẫu,
 * thay đổi nội dung và xử lý các kịch bản giao tiếp khác nhau.
 */
class EmailService {
  /**
   * Gửi email thông báo khởi tạo hệ thống thành công.
   * @private
   */
  static _sendInitializationSuccessEmail() {
    const properties = PropertiesService.getScriptProperties();
    const userEmail = properties.getProperty(SCRIPT_PROPERTIES_KEYS.EMAIL);
    if (!userEmail) return;

    const studentId = properties.getProperty(SCRIPT_PROPERTIES_KEYS.STUDENT_ID);
    const webappUrl =
      properties.getProperty(SCRIPT_PROPERTIES_KEYS.WEBAPP_URL) ||
      ScriptApp.getService().getUrl();

    const subject = "✅ [timetableSys] Hệ thống của bạn đã sẵn sàng!";
    const body = `
Chào bạn,

Hệ thống timetableSys đã được khởi tạo thành công cho tài khoản của bạn.

THÔNG TIN CẤU HÌNH:
- Mã số sinh viên: ${studentId}
- Email nhận thông báo: ${userEmail}
- Ngày khởi tạo: ${new Date().toLocaleString("vi-VN")}

Từ bây giờ, lịch học sẽ được tự động đồng bộ vào Google Calendar của bạn.
Bạn có thể truy cập Bảng điều khiển để quản lý hệ thống bất cứ lúc nào tại:
${webappUrl}

Chúc bạn một ngày học tập hiệu quả!
    `.trim();

    MailApp.sendEmail(userEmail, subject, body);
    Logger.log(`Đã gửi email xác nhận khởi tạo đến ${userEmail}`);
  }

  /**
   * Gửi email thông báo về các thay đổi lịch học (thêm/xóa).
   * @param {Array<object>} eventsToAdd - Các sự kiện mới.
   * @param {Array<object>} eventsToDelete - Các sự kiện bị hủy.
   */
  static sendChangeNotification(eventsToAdd, eventsToDelete) {
    const properties = PropertiesService.getScriptProperties();
    const userEmail = properties.getProperty(SCRIPT_PROPERTIES_KEYS.EMAIL);
    if (!userEmail) return;

    const geminiApiKey = properties.getProperty(
      SCRIPT_PROPERTIES_KEYS.GEMINI_API_KEY,
    );
    const geminiTone =
      properties.getProperty(SCRIPT_PROPERTIES_KEYS.GEMINI_TONE) || "friendly";
    const webappUrl =
      properties.getProperty(SCRIPT_PROPERTIES_KEYS.WEBAPP_URL) ||
      ScriptApp.getService().getUrl();

    let emailBody = "";
    const totalChanges = eventsToAdd.length + eventsToDelete.length;
    const subject = `[Lịch học] Có ${totalChanges} thay đổi mới`;

    try {
      if (geminiApiKey) {
        Logger.log("EmailService: Đang gọi AI để tóm tắt thay đổi...");
        // --- START: CODE SỬA LỖI & THÊM TÍNH NĂNG ---
        const geminiStyle =
          properties.getProperty(SCRIPT_PROPERTIES_KEYS.GEMINI_TONE) ||
          "Chi tiết";
        const geminiCustomPrompt =
          properties.getProperty(SCRIPT_PROPERTIES_KEYS.GEMINI_CUSTOM_PROMPT) ||
          "";
        emailBody = GeminiService.summarizeChanges(
          eventsToAdd,
          eventsToDelete,
          geminiStyle,
          geminiCustomPrompt,
        );
      } else {
        throw new Error("Không có Gemini API Key.");
      }
    } catch (e) {
      Logger.log(
        `EmailService: Không thể dùng AI (${e.message}). Tạo thông báo thường.`,
      );
      const formatEvent = (event) =>
        `- ${event.TenMonHoc} (Phòng ${event.TenPhong}) lúc ${new Date(
          event.ThoiGianBD,
        ).toLocaleString("vi-VN")}`;
      const addedText =
        eventsToAdd.length > 0
          ? `CÁC BUỔI HỌC MỚI:\n${eventsToAdd.map(formatEvent).join("\n")}`
          : "";
      const deletedText =
        eventsToDelete.length > 0
          ? `CÁC BUỔI HỌC BỊ HỦY:\n${eventsToDelete
              .map(formatEvent)
              .join("\n")}`
          : "";
      emailBody = `Chào bạn,\n\nHệ thống vừa phát hiện các thay đổi trong lịch học của bạn:\n\n${addedText}\n\n${deletedText}`;
    }

    const emailFooter = `
---
Để quản lý hệ thống, truy cập Bảng điều khiển:
${webappUrl}
    `.trim();
    emailBody += `\n\n${emailFooter}`;

    MailApp.sendEmail(userEmail, subject, emailBody);
    Logger.log(
      `Đã gửi email thông báo ${totalChanges} thay đổi đến ${userEmail}.`,
    );
  }

  /**
   * Gửi email cảnh báo khi hệ thống gặp lỗi vận hành nghiêm trọng.
   * @param {Error} error - Đối tượng lỗi.
   * @param {string} context - Ngữ cảnh xảy ra lỗi (VD: "khi đang cập nhật nhanh").
   */
  static sendErrorNotification(error, context) {
    const properties = PropertiesService.getScriptProperties();
    const userEmail = properties.getProperty(SCRIPT_PROPERTIES_KEYS.EMAIL);
    if (!userEmail) return;

    const subject = `️⚠️ [timetableSys] Hệ thống gặp sự cố`;
    const body = `
Chào bạn,

Hệ thống timetableSys đã gặp phải một sự cố ${context}.

CHI TIẾT LỖI:
${error.message}

HÀNH ĐỘNG ĐỀ XUẤT:
- Thường thì đây chỉ là lỗi tạm thời, bạn có thể thử lại thao tác sau vài phút.
- Nếu sự cố vẫn tiếp diễn, chức năng "Reset Hệ thống" trong menu "Nâng cao" có thể giúp khắc phục.

Nếu cần hỗ trợ thêm, vui lòng xem lại log hệ thống.
    `.trim();

    MailApp.sendEmail(userEmail, subject, body);
    Logger.log(
      `Đã gửi email thông báo lỗi đến ${userEmail}. Context: ${context}`,
    );
  }

  /**
   * Gửi email thông báo khi hệ thống chạy và không phát hiện thay đổi nào.
   * @param {number} checkedEventsCount - Số lượng sự kiện đã được kiểm tra.
   * @param {string} syncDate - Ngày bắt đầu đồng bộ (YYYY-MM-DD).
   */
  static sendNoChangeNotificationEmail(checkedEventsCount, syncDate) {
    const properties = PropertiesService.getScriptProperties();
    const userEmail = properties.getProperty(SCRIPT_PROPERTIES_KEYS.EMAIL);
    if (!userEmail) return;

    const webappUrl =
      properties.getProperty(SCRIPT_PROPERTIES_KEYS.WEBAPP_URL) ||
      ScriptApp.getService().getUrl();
    const formattedDate = new Date(syncDate).toLocaleDateString("vi-VN");

    const subject = `✅ [timetableSys] Lịch học của bạn không có thay đổi`;
    const body = `
Chào bạn,

Hệ thống timetableSys vừa hoàn tất một lượt kiểm tra tự động vào lúc ${new Date().toLocaleString(
      "vi-VN",
    )}.

Kết quả:
- Đã quét ${checkedEventsCount} buổi học của bạn kể từ ngày ${formattedDate}.
- Không phát hiện bất kỳ sự thay đổi nào (thêm mới, hủy bỏ, hoặc dời lịch).

Lịch học của bạn trên Google Calendar vẫn đang được cập nhật đầy đủ và chính xác.

Bạn có thể truy cập Bảng điều khiển để quản lý hệ thống bất cứ lúc nào tại:
${webappUrl}

Chúc bạn một ngày tốt lành!
    `.trim();

    MailApp.sendEmail(userEmail, subject, body);
    Logger.log(`Đã gửi email "Không có thay đổi" đến ${userEmail}.`);
  }

  /**
   * Gửi email hướng dẫn người dùng khi mất kết nối tới tài nguyên gốc.
   * @param {'Spreadsheet' | 'Calendar'} resourceType - Loại tài nguyên bị mất.
   * @param {string} resourceId - ID của tài nguyên đã mất.
   */
  static sendResourceNotFoundErrorEmail(resourceType, resourceId) {
    const properties = PropertiesService.getScriptProperties();
    const userEmail = properties.getProperty(SCRIPT_PROPERTIES_KEYS.EMAIL);
    if (!userEmail) return;

    // Cơ chế chống spam mail
    const now = Date.now();
    const lastSent = parseInt(
      properties.getProperty(
        SCRIPT_PROPERTIES_KEYS.LAST_RESOURCE_ERROR_EMAIL_SENT,
      ) || "0",
    );
    // Chỉ gửi lại email sau mỗi 6 giờ
    if (now - lastSent < 6 * 60 * 60 * 1000) {
      Logger.log("Email lỗi tài nguyên đã được gửi gần đây. Bỏ qua lần này.");
      return;
    }
    properties.setProperty(
      SCRIPT_PROPERTIES_KEYS.LAST_RESOURCE_ERROR_EMAIL_SENT,
      now.toString(),
    );

    const isSheet = resourceType === "Spreadsheet";
    const resourceName = isSheet ? "file Google Sheet" : "lịch Google Calendar";
    const trashLocation = isSheet ? "Google Drive" : "Google Calendar";
    const resourceObjectName = isSheet
      ? `TimetableSys_DB`
      : "Lịch Học LHU [Tự động]";

    const subject = `️🆘 [timetableSys] Cần bạn trợ giúp: Mất kết nối tới ${resourceName}`;
    const body = `
Chào bạn,

Hệ thống timetableSys vừa phát hiện không thể truy cập vào ${resourceName} (ID: ${resourceId}).
Điều này có thể do tài nguyên này đã bị xóa hoặc bạn đã thu hồi quyền truy cập.

BẠN CÓ THỂ LÀM GÌ?

1.  **KHÔI PHỤC (Ưu tiên):**
    - Vui lòng kiểm tra **Thùng rác (Trash)** trong ${trashLocation} của bạn.
    - Tìm tài nguyên có tên "${resourceObjectName}" và nhấn khôi phục (Restore).
    - Sau khi khôi phục, hãy tải lại Bảng điều khiển. Hệ thống sẽ tự động kết nối lại.

2.  **TẠO LẠI (Nếu không tìm thấy):**
    - Nếu bạn không thể khôi phục, đừng lo lắng!
    - Hãy truy cập Bảng điều khiển, vào menu "⚙️ Nâng cao..." và chọn "🔄 Reset Hệ thống".
    - Hệ thống sẽ tự động tạo lại một ${resourceName} hoàn toàn mới cho bạn.

Hệ thống sẽ tạm dừng một số chức năng cho đến khi kết nối được khôi phục.
     `.trim();

    MailApp.sendEmail(userEmail, subject, body);
    Logger.log(
      `Đã gửi email hướng dẫn lỗi mất tài nguyên ${resourceType} đến ${userEmail}.`,
    );
  }
}
