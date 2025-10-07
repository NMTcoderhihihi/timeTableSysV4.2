/**
 * @file services.Gemini.js
 * @description Service chuyên trách giao tiếp với Google AI (Gemini API).
 * Module này đóng gói toàn bộ logic cần thiết để gửi yêu cầu và xử lý
 * phản hồi từ Gemini, tách biệt hoàn toàn logic AI khỏi các quy trình nghiệp vụ khác.
 */
class GeminiService {
  /**
   * Định dạng một đối tượng sự kiện thành chuỗi văn bản cho prompt.
   * @private
   */
  static _formatEventForPrompt(event) {
    const startTime = new Date(event.ThoiGianBD);
    const day = startTime.toLocaleDateString("vi-VN", {
      weekday: "long",
      day: "numeric",
      month: "numeric",
    });
    const time = startTime.toLocaleTimeString("vi-VN", {
      hour: "2-digit",
      minute: "2-digit",
    });
    return `- ${event.TenMonHoc} (Phòng ${event.TenPhong}) lúc ${time} ngày ${day}.`;
  }

  /**
   * Gửi danh sách thay đổi đến Gemini API và nhận về bản tóm tắt.
   * @param {Array<object>} newEvents - Danh sách sự kiện mới.
   * @param {Array<object>} deletedEvents - Danh sách sự kiện bị hủy.
   * @param {string} tone - Giọng văn yêu cầu ("friendly" hoặc "direct").
   * @returns {string} Nội dung email do AI tạo ra.
   */
  static summarizeChanges(newEvents, deletedEvents, tone = "friendly") {
    const apiKey = PropertiesService.getScriptProperties().getProperty(
      SCRIPT_PROPERTIES_KEYS.GEMINI_API_KEY,
    );
    if (!apiKey) throw new Error("Gemini API Key chưa được cấu hình.");

    const url =
      "https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent?key=" +
      apiKey;

    let promptIntro =
      "Bạn là một trợ lý sinh viên thân thiện. Nhiệm vụ của bạn là viết một email thông báo về thay đổi lịch học.";
    let greeting = "Chào bạn,";
    if (tone === "direct") {
      promptIntro =
        "Bạn là một trợ lý thông tin. Nhiệm vụ của bạn là thông báo các thay đổi trong lịch học một cách trực tiếp, ngắn gọn và chính xác nhất.";
      greeting = "Thông báo thay đổi lịch học:";
    }

    const addedText =
      newEvents.length > 0
        ? `**Các buổi học mới được thêm:**\n${newEvents
            .map(this._formatEventForPrompt)
            .join("\n")}`
        : "";
    const deletedText =
      deletedEvents.length > 0
        ? `**Các buổi học đã bị hủy:**\n${deletedEvents
            .map(this._formatEventForPrompt)
            .join("\n")}`
        : "";

    const prompt = `
      ${promptIntro}
      **QUY TẮC BẮT BUỘC:**
      1. ĐỊNH DẠNG ĐẦU RA: Chỉ trả về văn bản thuần túy (plain text). TUYỆT ĐỐI KHÔNG sử dụng cú pháp Markdown.
      2. GIỌNG VĂN: ${
        tone === "friendly"
          ? "Thân thiện, gần gũi."
          : "Trực tiếp, đi thẳng vào vấn đề."
      } Bắt đầu bằng "${greeting}".
      3. CẤU TRÚC:
          - Nếu tổng số thay đổi lớn hơn 5: Liệt kê chi tiết các thay đổi trong 7 ngày tới, sau đó tóm tắt số lượng các thay đổi còn lại.
          - Nếu tổng số thay đổi nhỏ hơn hoặc bằng 5, hãy liệt kê tất cả.
          - Cố gắng nhóm các thay đổi theo môn học và nhận diện các trường hợp "dời lịch".
      4. CÂU CHÚC: Kết thúc email bằng MỘT trong các câu chúc ngẫu nhiên sau: "Hãy biến mỗi ngày thành một kiệt tác.", "Thành công không phải là đích đến, đó là cuộc hành trình.", "Cách tốt nhất để dự đoán tương lai là tạo ra nó."

      **Dữ liệu thay đổi:**
      ${addedText}
      ${deletedText}
    `;

    // ** MODIFIED: Thiết lập payload theo định dạng chuẩn mới nhất **
    const payload = {
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      generationConfig: {
        temperature: 0.5,
        topP: 0.95,
        topK: 40,
        maxOutputTokens: 1024,
      },
    };

    const options = {
      method: "post",
      contentType: "application/json",
      payload: JSON.stringify(payload),
      muteHttpExceptions: true,
    };

    const response = UrlFetchApp.fetch(url, options);
    const responseCode = response.getResponseCode();
    const responseText = response.getContentText();

    if (responseCode !== 200) {
      throw new Error(
        `Lỗi từ API Gemini (HTTP ${responseCode}). Chi tiết: ${responseText}`,
      );
    }

    const json = JSON.parse(responseText);
    if (json.candidates && json.candidates[0].content.parts[0]) {
      return json.candidates[0].content.parts[0].text;
    } else {
      const errorMessage = json.error
        ? json.error.message
        : "Không có nội dung hợp lệ trong phản hồi.";
      throw new Error(errorMessage);
    }
  }
}
