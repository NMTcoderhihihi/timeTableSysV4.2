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
    throw new Error("Hệ thống đang bận. Vui lòng đợi tác vụ trước hoàn tất.");
  }
  if (currentState === "RESOURCE_ERROR") {
    throw new Error(
      "Hệ thống đang ở trạng thái lỗi tài nguyên. Vui lòng khắc phục trước.",
    );
  }

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) {
    throw new Error(
      "Không thể lấy khóa tài nguyên tạm thời. Vui lòng thử lại.",
    );
  }

  try {
    properties.setProperty(SCRIPT_PROPERTIES_KEYS.SYSTEM_STATE, "PROCESSING");
    Logger.log(`SYSTEM STATE SET TO: PROCESSING. Context: ${context}`);
    return action();
  } catch (e) {
    // Lưới an toàn cuối cùng: Mở khóa và thông báo nếu có lỗi không mong muốn
    properties.setProperty(SCRIPT_PROPERTIES_KEYS.SYSTEM_STATE, "IDLE");
    EmailService.sendErrorNotification(e, context);
    Logger.log(
      `Lỗi nghiêm trọng trong runLockedTask. Đã mở khóa. Lỗi: ${e.message}`,
    );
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
    calendarId:
      properties.getProperty(SCRIPT_PROPERTIES_KEYS.CALENDAR_ID) || "",
    spreadsheetId:
      properties.getProperty(SCRIPT_PROPERTIES_KEYS.SPREADSHEET_ID) || "",
    pageSize:
      properties.getProperty(SCRIPT_PROPERTIES_KEYS.PAGE_SIZE) ||
      DEFAULT_SETTINGS.PAGE_SIZE,
    maxRetries:
      properties.getProperty(SCRIPT_PROPERTIES_KEYS.MAX_RETRIES) ||
      DEFAULT_SETTINGS.MAX_RETRIES,
    retryDelaySeconds:
      properties.getProperty(SCRIPT_PROPERTIES_KEYS.RETRY_DELAY_SECONDS) ||
      DEFAULT_SETTINGS.RETRY_DELAY_SECONDS,
    syncTime1: syncTimes[0] || "",
    syncTime2: syncTimes[1] || "",
    syncTime3: syncTimes[2] || "",
    syncStartDate:
      properties.getProperty(SCRIPT_PROPERTIES_KEYS.SYNC_START_DATE) || "",
    eventBatchSize:
      properties.getProperty(SCRIPT_PROPERTIES_KEYS.EVENT_BATCH_SIZE) ||
      DEFAULT_SETTINGS.EVENT_BATCH_SIZE,
    batchDelayMinutes:
      properties.getProperty(SCRIPT_PROPERTIES_KEYS.BATCH_DELAY_MINUTES) ||
      DEFAULT_SETTINGS.BATCH_DELAY_MINUTES,
    geminiApiKey:
      properties.getProperty(SCRIPT_PROPERTIES_KEYS.GEMINI_API_KEY) || "",
    geminiTone:
      properties.getProperty(SCRIPT_PROPERTIES_KEYS.GEMINI_TONE) || "friendly",
    webappUrl: properties.getProperty(SCRIPT_PROPERTIES_KEYS.WEBAPP_URL) || "",
  };
}

/**
 * @description Lưu các thay đổi từ form Cài đặt vào ScriptProperties. Đây là một
 * hành động nhanh và an toàn, không cần khóa hệ thống.
 * @param {object} settings - Đối tượng chứa các cài đặt mới từ UI.
 * @returns {string} Thông báo thành công.
 */
function controllers_Main_saveSettings(settings) {
  const properties = PropertiesService.getScriptProperties();
  if (!settings.studentId || !settings.email)
    throw new Error("Mã số sinh viên và Email là bắt buộc.");

  const syncTimes = [
    roundTimeDownTo15Minutes(settings.syncTime1),
    roundTimeDownTo15Minutes(settings.syncTime2),
    roundTimeDownTo15Minutes(settings.syncTime3),
  ].filter(Boolean);

  const propertiesToSet = {
    [SCRIPT_PROPERTIES_KEYS.STUDENT_ID]: settings.studentId.trim(),
    [SCRIPT_PROPERTIES_KEYS.EMAIL]: settings.email.trim(),
    [SCRIPT_PROPERTIES_KEYS.CALENDAR_ID]: settings.calendarId.trim(),
    [SCRIPT_PROPERTIES_KEYS.PAGE_SIZE]:
      settings.pageSize || DEFAULT_SETTINGS.PAGE_SIZE,
    [SCRIPT_PROPERTIES_KEYS.MAX_RETRIES]:
      settings.maxRetries || DEFAULT_SETTINGS.MAX_RETRIES,
    [SCRIPT_PROPERTIES_KEYS.RETRY_DELAY_SECONDS]:
      settings.retryDelaySeconds || DEFAULT_SETTINGS.RETRY_DELAY_SECONDS,
    [SCRIPT_PROPERTIES_KEYS.SYNC_TIMES]: JSON.stringify(syncTimes),
    [SCRIPT_PROPERTIES_KEYS.SYNC_START_DATE]: settings.syncStartDate || "",
    [SCRIPT_PROPERTIES_KEYS.EVENT_BATCH_SIZE]:
      settings.eventBatchSize || DEFAULT_SETTINGS.EVENT_BATCH_SIZE,
    [SCRIPT_PROPERTIES_KEYS.BATCH_DELAY_MINUTES]:
      settings.batchDelayMinutes || DEFAULT_SETTINGS.BATCH_DELAY_MINUTES,
    [SCRIPT_PROPERTIES_KEYS.GEMINI_API_KEY]: settings.geminiApiKey
      ? settings.geminiApiKey.trim()
      : "",
    [SCRIPT_PROPERTIES_KEYS.GEMINI_TONE]: settings.geminiTone || "friendly",
    [SCRIPT_PROPERTIES_KEYS.WEBAPP_URL]: settings.webappUrl
      ? settings.webappUrl.trim()
      : "",
  };

  properties.setProperties(propertiesToSet, false);
  return "Lưu cài đặt thành công!";
}

/**
 * @description Kích hoạt luồng khởi tạo hệ thống lần đầu. Bao gồm việc tạo
 * tài nguyên, tải toàn bộ lịch học và bắt đầu quá trình tạo sự kiện nền.
 * @returns {string} Thông báo kết quả cho UI.
 */
function controllers_Main_initializeSystem() {
  return runLockedTask("trong quá trình khởi tạo", () => {
    const properties = PropertiesService.getScriptProperties();
    properties.setProperty(
      SCRIPT_PROPERTIES_KEYS.SYSTEM_STATUS_MESSAGE,
      "Đang tạo tài nguyên Sheet & Calendar...",
    );

    SheetService._getSpreadsheet();
    CalendarService._getCalendar();

    properties.setProperty(
      SCRIPT_PROPERTIES_KEYS.SYSTEM_STATUS_MESSAGE,
      "Đang tải dữ liệu lịch học từ API...",
    );
    const userDefinedStartDate = properties.getProperty(
      SCRIPT_PROPERTIES_KEYS.SYNC_START_DATE,
    );
    const startDate = userDefinedStartDate
      ? userDefinedStartDate
      : new Date().toISOString().split("T")[0];

    const apiEvents = ApiService.fetchAllSchedulePages(startDate);

    properties.setProperty(
      SCRIPT_PROPERTIES_KEYS.SYSTEM_STATUS_MESSAGE,
      `Đã tải ${apiEvents.length} sự kiện. Đang xử lý...`,
    );

    const processedEvents = apiEvents.map((event) => ({
      ...event,
      eventHash: createEventHash(event),
      lastUpdated: new Date().toISOString(),
      daCheckIn: "",
      googleCalendarEventId: "",
    }));

    SheetService.writeToSheet(SHEET_NAMES.PROCESSED_SCHEDULE, processedEvents);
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
  return runLockedTask("trong quá trình reset", () => {
    const properties = PropertiesService.getScriptProperties();
    properties.setProperty(
      SCRIPT_PROPERTIES_KEYS.SYSTEM_STATUS_MESSAGE,
      "Bắt đầu quá trình reset...",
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
    properties.setProperty(
      SCRIPT_PROPERTIES_KEYS.SYSTEM_STATUS_MESSAGE,
      "Đã xóa dữ liệu cũ. Bắt đầu khởi tạo lại...",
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
  Logger.log("!!! KÍCH HOẠT TẮT HỆ THỐNG !!!");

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
    Logger.log(
      `Lỗi khi dọn dẹp tài nguyên (có thể đã bị xóa thủ công): ${e.message}`,
    );
  }

  // Xóa tất cả các cài đặt
  properties.deleteAllProperties();
  Logger.log(
    "Đã xóa toàn bộ Script Properties. Hệ thống đã được tắt hoàn toàn.",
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
  return runLockedTask("khi cập nhật nhanh", () => {
    const properties = PropertiesService.getScriptProperties();
    properties.setProperty(
      SCRIPT_PROPERTIES_KEYS.SYSTEM_STATUS_MESSAGE,
      "Đang kiểm tra và sửa lỗi liên kết...",
    );

    const repairedCount = SheetService.repairFutureEventLinks();
    if (repairedCount > 0) {
      properties.setProperty(
        SCRIPT_PROPERTIES_KEYS.SYSTEM_STATUS_MESSAGE,
        `Đã tự động sửa ${repairedCount} liên kết Calendar bị lỗi.`,
      );
      Utilities.sleep(2000); // Dừng 2s để người dùng thấy thông báo
    }

    let syncDate;
    if (startDateOption === "settings") {
      syncDate =
        properties.getProperty(SCRIPT_PROPERTIES_KEYS.SYNC_START_DATE) ||
        new Date().toISOString().split("T")[0];
    } else {
      syncDate = startDateOption || new Date().toISOString().split("T")[0];
    }

    properties.setProperty(
      SCRIPT_PROPERTIES_KEYS.SYSTEM_STATUS_MESSAGE,
      `Đang tải dữ liệu từ API (BĐ: ${syncDate})...`,
    );

    const apiEvents = ApiService.fetchAllSchedulePages(syncDate);
    const now = new Date();

    const validEvents = [];
    const cancelledEvents = [];
    const validStatuses = [0, 4, 5, 10]; // Các trạng thái hợp lệ

    apiEvents.forEach((e) => {
      if (new Date(e.ThoiGianBD) > now) {
        // Chỉ xử lý sự kiện trong tương lai
        const eventWithHash = { ...e, eventHash: createEventHash(e) };
        if (validStatuses.includes(e.TinhTrang) && e.calenType !== 2) {
          validEvents.push(eventWithHash);
        } else {
          cancelledEvents.push(eventWithHash);
        }
      }
    });

    properties.setProperty(
      SCRIPT_PROPERTIES_KEYS.SYSTEM_STATUS_MESSAGE,
      `Đang so sánh ${validEvents.length} sự kiện hợp lệ...`,
    );

    SheetService.writeToSheet(SHEET_NAMES.CURRENT_SCHEDULE, validEvents);

    const oldHashes = SheetService.getFutureEventHashes(
      SHEET_NAMES.PROCESSED_SCHEDULE,
    );
    const newHashes = new Set(validEvents.map((e) => e.eventHash));

    const addedHashes = [...newHashes].filter((h) => !oldHashes.has(h));
    const deletedHashes = [...oldHashes].filter((h) => !newHashes.has(h));

    // Xác định tất cả các sự kiện cần bị xóa khỏi Calendar
    const allProcessedData = SheetService.getAllData(
      SHEET_NAMES.PROCESSED_SCHEDULE,
    );
    const cancelledEventHashes = new Set(
      cancelledEvents.map((e) => e.eventHash),
    );

    const eventsToDeleteOnCalendar = allProcessedData.filter(
      (e) =>
        new Date(e.ThoiGianBD) > now && // Chỉ xóa sự kiện tương lai
        (deletedHashes.includes(e.eventHash) ||
          cancelledEventHashes.has(e.eventHash)),
    );

    const eventsToAdd = validEvents.filter((e) =>
      addedHashes.includes(e.eventHash),
    );

    if (eventsToAdd.length === 0 && eventsToDeleteOnCalendar.length === 0) {
      handleBatchCompletion(properties); // Dọn dẹp và mở khóa
      return "Hoàn tất. Không có thay đổi nào được phát hiện.";
    }

    properties.setProperty(
      SCRIPT_PROPERTIES_KEYS.SYSTEM_STATUS_MESSAGE,
      `Phát hiện ${eventsToAdd.length} mới, ${eventsToDeleteOnCalendar.length} hủy/báo nghỉ. Đang xử lý...`,
    );

    // Thực hiện xóa trên Calendar
    const eventIdsToDelete = eventsToDeleteOnCalendar
      .map((e) => e.googleCalendarEventId)
      .filter(Boolean);
    if (eventIdsToDelete.length > 0) {
      CalendarService.clearSystemEvents(eventIdsToDelete);
    }

    // Gửi thông báo thay đổi
    EmailService.sendChangeNotification(eventsToAdd, eventsToDeleteOnCalendar);

    // Commit dữ liệu mới vào sheet chính
    SheetService.commitChanges();

    // Bắt đầu tạo sự kiện mới trong nền
    const batchResult = CalendarService.createEventsInBatch(eventsToAdd);

    return `Cập nhật hoàn tất: ${eventsToAdd.length} thêm, ${eventsToDeleteOnCalendar.length} xóa/hủy. ${batchResult.message}`;
  });
}

/**
 * @description Lấy và tính toán dữ liệu chuyên cần cho tab Báo cáo.
 * @returns {object} Dữ liệu đã xử lý hoặc thông báo lỗi.
 */
function controllers_Main_getDashboardData() {
  const allData = SheetService.getAllData(SHEET_NAMES.PROCESSED_SCHEDULE);
  const now = new Date();
  const pastEvents = allData.filter((e) => new Date(e.ThoiGianBD) < now);

  if (pastEvents.length === 0) {
    return { error: "Chưa có dữ liệu buổi học trong quá khứ để thống kê." };
  }

  const summaryBySubject = {};
  pastEvents.forEach((event) => {
    const subject = event.TenMonHoc;
    if (!summaryBySubject[subject]) {
      summaryBySubject[subject] = { total: 0, present: 0, absent: 0 };
    }
    summaryBySubject[subject].total++;
    if (String(event.daCheckIn).toLowerCase() === "true") {
      summaryBySubject[subject].present++;
    } else {
      // Chỉ tính là vắng nếu trạng thái là 'false', bỏ qua các trạng thái rỗng
      if (String(event.daCheckIn).toLowerCase() === "false") {
        summaryBySubject[subject].absent++;
      }
    }
  });

  // Chuyển đổi sang định dạng mảng cho Google Charts
  const dashboardData = [];
  for (const subject in summaryBySubject) {
    const { total, present, absent } = summaryBySubject[subject];
    const attendanceRate = total > 0 ? Math.round((present / total) * 100) : 0;
    dashboardData.push({
      subject,
      total,
      present,
      absent,
      rate: attendanceRate,
    });
  }

  return { dashboardData };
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
      Logger.log("PROCESS_BATCH: Hàng đợi rỗng. Dọn dẹp và kết thúc.");
      handleBatchCompletion(properties);
      return;
    }

    const queue = JSON.parse(queueRaw);
    const totalBatches = queue.length;
    const batchToProcess = queue.shift();

    if (!batchToProcess || batchToProcess.length === 0) {
      Logger.log("PROCESS_BATCH: Hàng đợi rỗng sau khi parse. Kết thúc.");
      handleBatchCompletion(properties);
      return;
    }

    const currentBatchNum = totalBatches - queue.length;
    properties.setProperty(
      SCRIPT_PROPERTIES_KEYS.SYSTEM_STATUS_MESSAGE,
      `Đang xử lý lô ${currentBatchNum}/${totalBatches} (${batchToProcess.length} sự kiện)...`,
    );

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
        Utilities.sleep(400); // Giảm sleep để tăng tốc
      } catch (e) {
        Logger.log(
          `❌ Lỗi khi tạo sự kiện '${eventData.TenMonHoc}': ${e.message}`,
        );
      }
    });

    if (updatesForSheet.length > 0) {
      SheetService.updateEventIds(
        SHEET_NAMES.PROCESSED_SCHEDULE,
        updatesForSheet,
      );
    }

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
    Logger.log(
      `LỖI NGHIÊM TRỌNG TRONG BATCH PROCESSING: ${error.message}\n${error.stack}`,
    );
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
  Logger.log("PROCESS_BATCH: Hoàn tất! SYSTEM STATE SET TO: IDLE");
}
