/**
 * @file controllers.Main.js
 * @description Controller chính của ứng dụng. Module này là điểm vào cho tất cả
 * các yêu cầu từ giao diện người dùng (client-side). Nó không chứa logic nghiệp vụ
 * phức tạp mà đóng vai trò điều phối (orchestrator), gọi các service tương ứng
 * (SheetService, CalendarService, ApiService, EmailService) để thực thi nhiệm vụ,
 * quản lý trạng thái hệ thống và xử lý lỗi ở cấp độ cao nhất.
 */

// =====================================================================================
// HÀM QUẢN LÝ TRẠNG THÁI VÀ KHÓA HỆ THỐNG
// =====================================================================================

/**
 * @description "Cổng" an toàn để thực thi các tác vụ dài. Nó kiểm tra và đặt
 * trạng thái hệ thống thành 'PROCESSING', ngăn chặn các hành động xung đột.
 * Nếu có lỗi xảy ra trong quá trình thực thi, nó sẽ bắt lỗi, mở khóa hệ thống
 * và thông báo cho người dùng.
 * @param {string} context - Mô tả ngắn gọn về tác vụ đang chạy (VD: "khi khởi tạo").
 * @param {Function} action - Hàm chứa logic nghiệp vụ cần được thực thi an toàn.
 * @returns {*} Kết quả trả về của hàm action.
 */
function runLockedTask(context, action) {
  const properties = PropertiesService.getScriptProperties();
  const currentState = properties.getProperty(
    SCRIPT_PROPERTIES_KEYS.SYSTEM_STATE,
  );

  if (currentState === "PROCESSING") {
    // --- ADDED LOG ---
    LoggerService.log(
      "Yêu cầu bị từ chối do hệ thống đang bận.",
      "WARN",
      context,
    );
    throw new Error("Hệ thống đang bận. Vui lòng đợi tác vụ trước hoàn tất.");
  }
  if (currentState === "RESOURCE_ERROR") {
    // --- ADDED LOG ---
    LoggerService.log("Yêu cầu bị từ chối do lỗi tài nguyên.", "WARN", context);
    throw new Error(
      "Hệ thống đang ở trạng thái lỗi tài nguyên. Vui lòng khắc phục trước.",
    );
  }

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) {
    // --- ADDED LOG ---
    LoggerService.log(
      "Không thể thực thi do không lấy được khóa tài nguyên.",
      "WARN",
      context,
    );
    throw new Error(
      "Không thể lấy khóa tài nguyên tạm thời. Vui lòng thử lại.",
    );
  }

  try {
    properties.setProperty(SCRIPT_PROPERTIES_KEYS.SYSTEM_STATE, "PROCESSING");
    // --- ADDED LOG ---
    LoggerService.log(
      `Hệ thống chuyển sang trạng thái [PROCESSING].`,
      "INFO",
      context,
    );
    return action();
  } catch (e) {
    // Lưới an toàn cuối cùng: Mở khóa và thông báo nếu có lỗi không mong muốn
    properties.setProperty(SCRIPT_PROPERTIES_KEYS.SYSTEM_STATE, "IDLE");
    // --- ADDED LOG ---
    LoggerService.log(
      `Lỗi nghiêm trọng: ${e.message}. Hệ thống đã được mở khóa.`,
      "ERROR",
      context,
    );
    EmailService.sendErrorNotification(e, context);
    throw e;
  } finally {
    lock.releaseLock();
  }
}

// =====================================================================================
// HÀM ĐƯỢC GỌI TỪ CLIENT-SIDE (GIAO DIỆN WEB APP)
// =====================================================================================

/**
 * @description Cung cấp "nhịp tim" của hệ thống cho giao diện. Trả về một đối tượng
 * chứa tất cả các trạng thái cần thiết để UI có thể tự quyết định hiển thị/ẩn
 * các thành phần và bật/tắt các nút bấm.
 * @returns {object} Trạng thái hệ thống chi tiết.
 */
function controllers_Main_getSystemStatus() {
  const properties = PropertiesService.getScriptProperties();

  // Kiểm tra kết nối tài nguyên gốc - Self-healing cấp 1
  try {
    const spreadsheetId = properties.getProperty(
      SCRIPT_PROPERTIES_KEYS.SPREADSHEET_ID,
    );
    if (spreadsheetId) SpreadsheetApp.openById(spreadsheetId).getName();

    const calendarId = properties.getProperty(
      SCRIPT_PROPERTIES_KEYS.CALENDAR_ID,
    );
    if (calendarId) CalendarApp.getCalendarById(calendarId).getName();
  } catch (e) {
    properties.setProperty(
      SCRIPT_PROPERTIES_KEYS.SYSTEM_STATE,
      "RESOURCE_ERROR",
    );
    Logger.log(`Phát hiện lỗi tài nguyên: ${e.message}`);
    // Không cần gửi mail ở đây, vì hàm getSpreadsheet/getCalendar sẽ xử lý
  }

  const studentId = properties.getProperty(SCRIPT_PROPERTIES_KEYS.STUDENT_ID);
  const email = properties.getProperty(SCRIPT_PROPERTIES_KEYS.EMAIL);
  const isConfigured = !!(studentId && email);

  const isInitialized = !!properties.getProperty(
    SCRIPT_PROPERTIES_KEYS.SPREADSHEET_ID,
  );

  const isAutoSyncActive =
    properties.getProperty(SCRIPT_PROPERTIES_KEYS.IS_AUTO_SYNC_ACTIVE) ===
    "true";

  const systemState =
    properties.getProperty(SCRIPT_PROPERTIES_KEYS.SYSTEM_STATE) || "IDLE";
  const statusMessage =
    properties.getProperty(SCRIPT_PROPERTIES_KEYS.SYSTEM_STATUS_MESSAGE) || "";

  return {
    isConfigured,
    isInitialized,
    isAutoSyncActive,
    systemState, // 'IDLE', 'PROCESSING', 'RESOURCE_ERROR'
    statusMessage,
  };
}

/**
 * @description Lấy tất cả các cài đặt hiện tại được lưu trong ScriptProperties
 * để điền vào form trên giao diện Cài đặt.
 * @returns {object} Đối tượng chứa các giá trị cài đặt.
 */
function controllers_Main_getSettings() {
  const properties = PropertiesService.getScriptProperties();
  const syncTimesRaw =
    properties.getProperty(SCRIPT_PROPERTIES_KEYS.SYNC_TIMES) ||
    DEFAULT_SETTINGS.SYNC_TIMES;
  const syncTimes = JSON.parse(syncTimesRaw);

  return {
    studentId: properties.getProperty(SCRIPT_PROPERTIES_KEYS.STUDENT_ID) || "",
    email: properties.getProperty(SCRIPT_PROPERTIES_KEYS.EMAIL) || "",
    syncStartDate:
      properties.getProperty(SCRIPT_PROPERTIES_KEYS.SYNC_START_DATE) || "",

    // --- START: CODE SỬA LỖI & THÊM TÍNH NĂNG ---
    // Tự động hóa & Hiệu suất
    syncTime1: syncTimes[0] || "",
    syncTime2: syncTimes[1] || "",
    syncTime3: syncTimes[2] || "",
    eventBatchSize:
      properties.getProperty(SCRIPT_PROPERTIES_KEYS.EVENT_BATCH_SIZE) ||
      DEFAULT_SETTINGS.EVENT_BATCH_SIZE,
    batchDelayMinutes:
      properties.getProperty(SCRIPT_PROPERTIES_KEYS.BATCH_DELAY_MINUTES) ||
      DEFAULT_SETTINGS.BATCH_DELAY_MINUTES,
    geminiApiKey:
      properties.getProperty(SCRIPT_PROPERTIES_KEYS.GEMINI_API_KEY) || "",
    geminiTone:
      properties.getProperty(SCRIPT_PROPERTIES_KEYS.GEMINI_TONE) || "Chi tiết",
    geminiCustomPrompt:
      properties.getProperty(SCRIPT_PROPERTIES_KEYS.GEMINI_CUSTOM_PROMPT) ||
      "Hãy viết một cách thân thiện và thông báo rõ ràng các thay đổi.",
    // --- END: CODE SỬA LỖI & THÊM TÍNH NĂNG ---
  };
}

/**
 * @description Lưu các thay đổi từ form Cài đặt vào ScriptProperties. Đây là một
 * hành động nhanh và an toàn, không cần khóa hệ thống.
 * @param {object} settings - Đối tượng chứa các cài đặt mới từ UI.
 * @returns {string} Thông báo thành công.
 */
function controllers_Main_saveSettings(settings) {
  // --- START: CODE SỬA LỖI ---
  if (!settings || !settings.studentId || !settings.email) {
    throw new Error("Mã số sinh viên và Email là các trường bắt buộc.");
  }

  const properties = PropertiesService.getScriptProperties();

  // --- START: CODE SỬA LỖI & THÊM TÍNH NĂNG ---
  const syncTimes = [
    settings.syncTime1,
    settings.syncTime2,
    settings.syncTime3,
  ].filter(Boolean);

  const propertiesToSet = {
    [SCRIPT_PROPERTIES_KEYS.STUDENT_ID]: settings.studentId.trim(),
    [SCRIPT_PROPERTIES_KEYS.EMAIL]: settings.email.trim(),
    [SCRIPT_PROPERTIES_KEYS.SYNC_START_DATE]: settings.syncStartDate || "",

    // Tự động hóa & Hiệu suất
    [SCRIPT_PROPERTIES_KEYS.SYNC_TIMES]: JSON.stringify(syncTimes),
    [SCRIPT_PROPERTIES_KEYS.EVENT_BATCH_SIZE]:
      settings.eventBatchSize || DEFAULT_SETTINGS.EVENT_BATCH_SIZE,

    // Cấu hình AI
    [SCRIPT_PROPERTIES_KEYS.GEMINI_API_KEY]: settings.geminiApiKey
      ? settings.geminiApiKey.trim()
      : "",
    [SCRIPT_PROPERTIES_KEYS.GEMINI_TONE]: settings.geminiTone || "Chi tiết",
    [SCRIPT_PROPERTIES_KEYS.GEMINI_CUSTOM_PROMPT]:
      settings.geminiCustomPrompt || "",
  };
  // --- END: CODE SỬA LỖI & THÊM TÍNH NĂNG ---

  properties.setProperties(propertiesToSet, false);
  return "Lưu cài đặt thành công!";
}

/**
 * @description Kích hoạt luồng khởi tạo hệ thống lần đầu. Bao gồm việc tạo
 * tài nguyên, tải toàn bộ lịch học và bắt đầu quá trình tạo sự kiện nền.
 * @returns {string} Thông báo kết quả cho UI.
 */
function controllers_Main_initializeSystem() {
  return runLockedTask("Initialize", () => {
    const properties = PropertiesService.getScriptProperties();
    LoggerService.log(
      "Bắt đầu luồng Khởi tạo hệ thống...",
      "INFO",
      "Initialize",
    );

    SheetService._getSpreadsheet();
    CalendarService._getCalendar();

    // --- ADDED LOG ---
    LoggerService.log(
      "Đã khởi tạo/xác thực tài nguyên (Sheet & Calendar).",
      "INFO",
      "Initialize",
    );

    const userDefinedStartDate = properties.getProperty(
      SCRIPT_PROPERTIES_KEYS.SYNC_START_DATE,
    );
    const startDate = userDefinedStartDate
      ? userDefinedStartDate
      : new Date().toISOString().split("T")[0];

    // --- ADDED LOG ---
    LoggerService.log(
      "Đang tải toàn bộ lịch học từ API...",
      "INFO",
      "Initialize",
    );

    const apiEvents = ApiService.fetchAllSchedulePages(startDate);

    // --- ADDED LOG ---
    LoggerService.log(
      `Đã tải thành công ${apiEvents.length} sự kiện. Bắt đầu xử lý.`,
      "INFO",
      "Initialize",
    );

    const processedEvents = apiEvents.map((event) => ({
      ...event,
      eventHash: createEventHash(event),
      lastUpdated: new Date().toISOString(),
      daCheckIn: "",
      googleCalendarEventId: "",
    }));

    SheetService.writeToSheet(SHEET_NAMES.PROCESSED_SCHEDULE, processedEvents);

    // --- ADDED LOG ---
    LoggerService.log(
      "Dữ liệu đã được xử lý. Chuẩn bị tạo sự kiện trên Calendar.",
      "INFO",
      "Initialize",
    );

    const result = CalendarService.createEventsInBatch(processedEvents);

    EmailService._sendInitializationSuccessEmail();

    return result.message;
  });
}

/**
 * @description Kích hoạt luồng reset hệ thống. Xóa dữ liệu cũ và bắt đầu lại
 * quá trình khởi tạo.
 * @param {1 | 2} resetOption - 1: Reset an toàn, 2: Xóa và tạo lại Calendar.
 * @returns {string} Thông báo kết quả cho UI.
 */
function controllers_Main_resetSystem(resetOption) {
  return runLockedTask("Reset", () => {
    // --- ADDED LOG ---
    LoggerService.log(
      `Bắt đầu luồng Reset (Tùy chọn: ${resetOption})...`,
      "INFO",
      "Reset",
    );

    if (resetOption === 2) {
      CalendarService.deleteAndRecreateCalendar();
    } else {
      const allData = SheetService.getAllData(SHEET_NAMES.PROCESSED_SCHEDULE);
      const eventIdsToDelete = allData
        .map((row) => row.googleCalendarEventId)
        .filter(Boolean);
      CalendarService.clearSystemEvents(eventIdsToDelete);
    }

    SheetService.clearAllData();

    // --- ADDED LOG ---
    LoggerService.log(
      "Đã xóa sạch dữ liệu cũ. Chuẩn bị khởi tạo lại.",
      "INFO",
      "Reset",
    );

    // Gọi lại hàm khởi tạo để bắt đầu chu trình mới
    return controllers_Main_initializeSystem();
  });
}

/**
 * @description Tắt hệ thống, dọn dẹp tài nguyên và xóa cài đặt.
 * Đây là hành động không thể hoàn tác.
 * @returns {string} Thông báo kết quả cho UI.
 */
function controllers_Main_shutdownSystem() {
  // --- ADDED LOG ---
  LoggerService.log("!!! KÍCH HOẠT TẮT HỆ THỐNG !!!", "WARN", "Shutdown");

  // Xóa trigger trước
  cleanupTriggers();
  Logger.log("Đã xóa tất cả trigger.");

  const properties = PropertiesService.getScriptProperties();

  // Dọn dẹp tài nguyên gốc
  try {
    const spreadsheetId = properties.getProperty(
      SCRIPT_PROPERTIES_KEYS.SPREADSHEET_ID,
    );
    if (spreadsheetId) DriveApp.getFileById(spreadsheetId).setTrashed(true);
    const calendarId = properties.getProperty(
      SCRIPT_PROPERTIES_KEYS.CALENDAR_ID,
    );
    if (calendarId) CalendarApp.getCalendarById(calendarId).deleteCalendar();
    Logger.log("Đã dọn dẹp tài nguyên gốc (Sheet & Calendar).");
  } catch (e) {
    // --- ADDED LOG ---
    LoggerService.log(
      `Lỗi khi dọn dẹp tài nguyên (có thể đã bị xóa thủ công): ${e.message}`,
      "WARN",
      "Shutdown",
    );
  }

  // Xóa tất cả các cài đặt
  properties.deleteAllProperties();

  // --- ADDED LOG ---
  LoggerService.log(
    "Đã xóa toàn bộ Script Properties. Hệ thống đã được tắt hoàn toàn.",
    "INFO",
    "Shutdown",
  );

  return "Hệ thống đã được tắt và toàn bộ dữ liệu đã được dọn dẹp.";
}

/**
 * Chạy luồng đồng bộ thông minh. Tải dữ liệu mới, so sánh,
 * và chỉ áp dụng các thay đổi (thêm/xóa), có xử lý các buổi "Báo nghỉ".
 * @param {string | 'settings' | null} startDate - Ngày bắt đầu tùy chỉnh (YYYY-MM-DD),
 * chuỗi 'settings' để dùng ngày trong cài đặt, hoặc null để dùng ngày hôm nay.
 * @returns {string} Thông báo kết quả cho UI.
 */
function controllers_Main_runIntelligentSync(startDateOption = null) {
  return runLockedTask("IntelligentSync", () => {
    const properties = PropertiesService.getScriptProperties();

    // --- ADDED LOG ---
    LoggerService.log(
      "Bắt đầu luồng Cập nhật Nhanh...",
      "INFO",
      "IntelligentSync",
    );

    const repairedCount = SheetService.repairFutureEventLinks();
    if (repairedCount > 0) {
      Utilities.sleep(2000);
    }

    let syncDate;
    if (startDateOption === "settings") {
      syncDate =
        properties.getProperty(SCRIPT_PROPERTIES_KEYS.SYNC_START_DATE) ||
        new Date().toISOString().split("T")[0];
    } else {
      syncDate = startDateOption || new Date().toISOString().split("T")[0];
    }

    // --- ADDED LOG ---
    LoggerService.log(
      `Đang tải lịch học mới từ ngày ${syncDate}...`,
      "INFO",
      "IntelligentSync",
    );

    const apiEvents = ApiService.fetchAllSchedulePages(syncDate);
    const now = new Date();

    const validApiEvents = apiEvents
      .filter((e) => new Date(e.ThoiGianBD) > now)
      .map((e) => ({ ...e, eventHash: createEventHash(e) }));

    const oldFutureEvents = SheetService.getAllData(
      SHEET_NAMES.PROCESSED_SCHEDULE,
    ).filter((e) => new Date(e.ThoiGianBD) > now);

    const { eventsToAdd, eventsToDelete } = diffSchedules(
      validApiEvents,
      oldFutureEvents,
    );

    // --- ADDED LOG ---
    LoggerService.log(
      `So sánh hoàn tất: ${eventsToAdd.length} thêm mới, ${eventsToDelete.length} bị hủy.`,
      "INFO",
      "IntelligentSync",
    );

    if (eventsToAdd.length === 0 && eventsToDelete.length === 0) {
      // --- ADDED LOG ---
      LoggerService.log(
        "Kết luận: Lịch học không có thay đổi.",
        "INFO",
        "IntelligentSync",
      );
      handleBatchCompletion(properties);
      EmailService.sendNoChangeNotificationEmail(apiEvents.length, syncDate);
      return `✅ Đã quét ${apiEvents.length} sự kiện. Lịch học không có thay đổi.`;
    }

    // --- ADDED LOG ---
    LoggerService.log(
      "Bắt đầu cập nhật các thay đổi lên Google Calendar...",
      "INFO",
      "IntelligentSync",
    );

    const eventIdsToDelete = eventsToDelete
      .map((e) => e.googleCalendarEventId)
      .filter(Boolean);
    if (eventIdsToDelete.length > 0) {
      CalendarService.clearSystemEvents(eventIdsToDelete);
    }

    // Gửi email thông báo
    EmailService.sendChangeNotification(eventsToAdd, eventsToDelete);

    // --- ADDED LOG ---
    LoggerService.log(
      "Đang áp dụng các thay đổi vào Google Sheet...",
      "INFO",
      "IntelligentSync",
    );

    SheetService.applyChanges(
      SHEET_NAMES.PROCESSED_SCHEDULE,
      eventsToAdd,
      eventsToDelete,
    );

    // Bắt đầu tạo sự kiện mới trên Calendar
    const batchResult = CalendarService.createEventsInBatch(eventsToAdd);

    return `Cập nhật hoàn tất: ${eventsToAdd.length} thêm, ${eventsToDelete.length} xóa. ${batchResult.message}`;
  });
}

/**
 * @description Lấy và tính toán dữ liệu cho toàn bộ tab Báo cáo.
 * @returns {object} Dữ liệu đã xử lý cho các biểu đồ.
 */
function controllers_Main_getReportData() {
  const properties = PropertiesService.getScriptProperties();
  const isInitialized = !!properties.getProperty(
    SCRIPT_PROPERTIES_KEYS.SPREADSHEET_ID,
  );
  if (!isInitialized) {
    return { error: "Hệ thống chưa được khởi tạo." };
  }

  const allData = SheetService.getAllData(SHEET_NAMES.PROCESSED_SCHEDULE);
  if (allData.length === 0) {
    return { error: "Chưa có dữ liệu lịch học để phân tích." };
  }

  const now = new Date();

  // --- Logic cho Biểu đồ 1: Chuyên cần ---
  const pastEvents = allData.filter((e) => new Date(e.ThoiGianBD) < now);
  const attendanceData = {};
  pastEvents.forEach((event) => {
    const subject = event.TenMonHoc;
    if (!attendanceData[subject]) {
      attendanceData[subject] = {
        total: 0,
        present: 0,
        absent: 0,
        unchecked: 0,
      };
    }
    attendanceData[subject].total++;
    if (event.daCheckIn === true || event.daCheckIn === "true") {
      attendanceData[subject].present++;
    } else if (event.daCheckIn === false || event.daCheckIn === "false") {
      attendanceData[subject].absent++;
    } else {
      attendanceData[subject].unchecked++;
    }
  });

  // --- Logic cho Biểu đồ 2: Phân bổ theo Thời gian ---
  const timeData = {
    "Chủ Nhật": 0,
    "Thứ 2": 0,
    "Thứ 3": 0,
    "Thứ 4": 0,
    "Thứ 5": 0,
    "Thứ 6": 0,
    "Thứ 7": 0,
  };
  allData.forEach((event) => {
    const dayIndex = new Date(event.ThoiGianBD).getDay();
    const dayName = Object.keys(timeData)[dayIndex];
    timeData[dayName]++;
  });
  const timeChartData = [["Ngày", "Số buổi học"]].concat(
    Object.entries(timeData),
  );

  // --- Logic cho Biểu đồ 3: Phân bổ theo Cơ sở ---
  const locationData = {};
  allData.forEach((event) => {
    const location = event.TenCoSo || "Không xác định";
    locationData[location] = (locationData[location] || 0) + 1;
  });
  const locationChartData = [["Cơ sở", "Số buổi học"]].concat(
    Object.entries(locationData),
  );

  return {
    attendanceData: Object.entries(attendanceData),
    timeChartData,
    locationChartData,
  };
}

// =====================================================================================
// CÁC HÀM TIỆN ÍCH VÀ HÀM NỀN (TRIGGER HANDLERS)
// =====================================================================================

/**
 * @description Hàm tiện ích, xóa các trigger theo tên hàm xử lý.
 * @param {string} [handlerFunction] - Tên hàm. Nếu để trống, xóa tất cả.
 */
function cleanupTriggers(handlerFunction) {
  const triggers = ScriptApp.getProjectTriggers();
  let deletedCount = 0;
  triggers.forEach((trigger) => {
    if (!handlerFunction || trigger.getHandlerFunction() === handlerFunction) {
      ScriptApp.deleteTrigger(trigger);
      deletedCount++;
    }
  });
  if (deletedCount > 0) Logger.log(`Đã xóa ${deletedCount} trigger.`);
}

/**
 * @description Hàm được gọi bởi trigger thời gian, kiểm tra xem có đến giờ
 * chạy đồng bộ tự động không.
 */
function controllers_Main_triggerHandler() {
  const properties = PropertiesService.getScriptProperties();
  const currentState = properties.getProperty(
    SCRIPT_PROPERTIES_KEYS.SYSTEM_STATE,
  );
  if (currentState === "PROCESSING" || currentState === "RESOURCE_ERROR") {
    Logger.log(
      `Trigger tự động bị bỏ qua do trạng thái hệ thống là: ${currentState}.`,
    );
    return;
  }

  const syncTimesRaw =
    properties.getProperty(SCRIPT_PROPERTIES_KEYS.SYNC_TIMES) || "[]";
  const syncTimes = JSON.parse(syncTimesRaw);
  if (syncTimes.length === 0) return;

  const now = getVietnamTime();
  const currentTimeString = formatToHourMinute(now);
  const roundedCurrentTime = roundTimeDownTo15Minutes(currentTimeString);

  if (syncTimes.includes(roundedCurrentTime)) {
    Logger.log(">>> TRÚNG THỜI ĐIỂM SYNC! Bắt đầu chạy đồng bộ thông minh...");
    controllers_Main_runIntelligentSync();
  }
}

/**
 * @description Hàm xử lý từng lô sự kiện, được gọi bởi trigger động. Chứa logic
 * an toàn để tự phục hồi nếu có lỗi xảy ra giữa chừng.
 */
function controllers_Main_processEventBatch() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(300000)) {
    // Khóa 5 phút để xử lý
    Logger.log(
      "PROCESS_BATCH: Không thể lấy khóa, có thể một luồng khác đang chạy.",
    );
    return;
  }

  const properties = PropertiesService.getScriptProperties();

  try {
    const queueRaw = properties.getProperty(SCRIPT_PROPERTIES_KEYS.BATCH_QUEUE);
    if (!queueRaw) {
      handleBatchCompletion(properties);
      return;
    }

    const queue = JSON.parse(queueRaw);
    if (!queue || queue.length === 0) {
      handleBatchCompletion(properties);
      return;
    }

    const totalBatches = JSON.parse(
      properties.getProperty(SCRIPT_PROPERTIES_KEYS.BATCH_QUEUE),
    ).length;
    const batchToProcess = queue.shift();
    const currentBatchNum = totalBatches - queue.length;

    // --- ADDED LOG ---
    const statusMessage = `Đang xử lý lô ${currentBatchNum}/${totalBatches} (${batchToProcess.length} sự kiện)...`;
    LoggerService.log(statusMessage, "INFO", "BatchProcessing");

    const calendar = CalendarService._getCalendar();
    const updatesForSheet = [];

    batchToProcess.forEach((eventData) => {
      try {
        const startTime = new Date(eventData.ThoiGianBD);
        const endTime = new Date(eventData.ThoiGianKT);
        if (isNaN(startTime.getTime()) || isNaN(endTime.getTime())) return;
        const { title, options } =
          CalendarService._buildEventDetails(eventData);
        const newEvent = calendar.createEvent(
          title,
          startTime,
          endTime,
          options,
        );

        updatesForSheet.push({
          eventHash: eventData.eventHash,
          newEventId: newEvent.getId(),
        });
        Utilities.sleep(400);
      } catch (e) {
        // --- ADDED LOG ---
        LoggerService.log(
          `Lỗi khi tạo sự kiện '${eventData.TenMonHoc}': ${e.message}`,
          "ERROR",
          "BatchProcessing",
        );
      }
    });

    if (updatesForSheet.length > 0) {
      SheetService.updateEventIds(
        SHEET_NAMES.PROCESSED_SCHEDULE,
        updatesForSheet,
      );
    }

    // --- ADDED LOG ---
    LoggerService.log(
      `Đã xử lý xong lô ${currentBatchNum}. ${updatesForSheet.length} sự kiện được tạo.`,
      "INFO",
      "BatchProcessing",
    );

    if (queue.length > 0) {
      properties.setProperty(
        SCRIPT_PROPERTIES_KEYS.BATCH_QUEUE,
        JSON.stringify(queue),
      );
      const delay = parseInt(
        properties.getProperty(SCRIPT_PROPERTIES_KEYS.BATCH_DELAY_MINUTES) ||
          DEFAULT_SETTINGS.BATCH_DELAY_MINUTES,
      );
      cleanupTriggers(HANDLER_FUNCTIONS.PROCESS_BATCH);
      ScriptApp.newTrigger(HANDLER_FUNCTIONS.PROCESS_BATCH)
        .timeBased()
        .after(delay * 60 * 1000)
        .create();
    } else {
      handleBatchCompletion(properties);
    }
  } catch (error) {
    handleBatchError(properties, error);
  } finally {
    lock.releaseLock();
  }
}

/**
 * @description Hàm tập trung logic dọn dẹp khi có lỗi trong quá trình xử lý lô.
 * @param {GoogleAppsScript.Properties.Properties} properties - Đối tượng properties.
 * @param {Error} error - Đối tượng lỗi.
 */
function handleBatchError(properties, error) {
  Logger.log("HANDLE_ERROR: Bắt đầu dọn dẹp hệ thống do có lỗi...");
  properties.deleteProperty(SCRIPT_PROPERTIES_KEYS.BATCH_QUEUE);
  properties.deleteProperty(SCRIPT_PROPERTIES_KEYS.SYSTEM_STATUS_MESSAGE);
  cleanupTriggers(HANDLER_FUNCTIONS.PROCESS_BATCH);
  properties.setProperty(SCRIPT_PROPERTIES_KEYS.SYSTEM_STATE, "IDLE");
  EmailService.sendErrorNotification(
    error,
    "trong quá trình xử lý sự kiện nền",
  );
  Logger.log("HANDLE_ERROR: Đã dọn dẹp xong. SYSTEM STATE SET TO: IDLE");
}

/**
 * @description Hàm tập trung logic khi hoàn tất xử lý tất cả các lô thành công.
 * @param {GoogleAppsScript.Properties.Properties} properties - Đối tượng properties.
 */
function handleBatchCompletion(properties) {
  properties.deleteProperty(SCRIPT_PROPERTIES_KEYS.BATCH_QUEUE);
  properties.deleteProperty(SCRIPT_PROPERTIES_KEYS.SYSTEM_STATUS_MESSAGE);
  cleanupTriggers(HANDLER_FUNCTIONS.PROCESS_BATCH);
  properties.setProperty(SCRIPT_PROPERTIES_KEYS.SYSTEM_STATE, "IDLE");

  // --- ADDED LOG ---
  LoggerService.log(
    "Tất cả các tác vụ nền đã hoàn tất. Hệ thống chuyển sang [IDLE].",
    "INFO",
    "BatchProcessing",
  );
}

/**
 * @description Bật hoặc tắt chức năng đồng bộ tự động.
 * @param {boolean} isEnabled - Trạng thái bật/tắt được gửi từ giao diện.
 * @returns {string} Thông báo thành công.
 */
function controllers_Main_toggleAutoSync(isEnabled) {
  const properties = PropertiesService.getScriptProperties();

  // Xóa tất cả các trigger tự động cũ để tránh trùng lặp
  ScriptApp.getProjectTriggers().forEach((trigger) => {
    if (trigger.getHandlerFunction() === HANDLER_FUNCTIONS.AUTO_SYNC_TRIGGER) {
      ScriptApp.deleteTrigger(trigger);
    }
  });

  if (isEnabled) {
    // Nếu bật, tạo trigger mới chạy mỗi 15 phút
    ScriptApp.newTrigger(HANDLER_FUNCTIONS.AUTO_SYNC_TRIGGER)
      .timeBased()
      .everyMinutes(TRIGGER_INTERVAL_MINUTES)
      .create();

    properties.setProperty(SCRIPT_PROPERTIES_KEYS.IS_AUTO_SYNC_ACTIVE, "true");
    // --- ADDED LOG ---
    LoggerService.log("Đã BẬT đồng bộ tự động.", "INFO", "AutoSync");
    return "Đã bật đồng bộ tự động.";
  } else {
    // Nếu tắt, chỉ cần xóa trigger và lưu trạng thái
    properties.setProperty(SCRIPT_PROPERTIES_KEYS.IS_AUTO_SYNC_ACTIVE, "false");
    // --- ADDED LOG ---
    LoggerService.log("Đã TẮT đồng bộ tự động.", "INFO", "AutoSync");
    return "Đã tắt đồng bộ tự động.";
  }
}

function controllers_Main_getSystemLog() {
  try {
    const properties = PropertiesService.getScriptProperties();
    const logsJson = properties.getProperty("SYSTEM_LIVE_LOG");
    if (logsJson) {
      return { logs: JSON.parse(logsJson) };
    }
    return { logs: [] }; // Trả về mảng rỗng nếu chưa có log
  } catch (e) {
    // Trả về một log lỗi duy nhất nếu có sự cố
    return {
      logs: [
        {
          timestamp: new Date().toISOString(),
          message: "Không thể tải nhật ký hệ thống.",
        },
      ],
    };
  }
}
