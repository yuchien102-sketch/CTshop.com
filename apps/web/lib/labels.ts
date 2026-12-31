const L:Record<string,string>={PENDING:'待處理',REVIEWING:'審核中',APPROVED:'已通過',REJECTED:'已退回',CONFIRMED:'已確認',FAILED:'失敗',CANCELLED:'已取消',PENDING_PAYMENT:'待付款',PAYMENT_REVIEW:'付款審核中',PAID:'已付款',PURCHASING:'採購中',SUPPLIER_PROCESSING:'供應商處理中',VERIFYING:'確認中',WAITING_DELIVERY:'待發貨',DELIVERED:'已發貨',COMPLETED:'已完成',OVERDUE:'逾期',REFUNDING:'退款中',DRAFT:'草稿',SENT:'已送出',QUOTED:'已報價',SELECTED:'已選定',BANK_TRANSFER:'轉帳',CASH_DEPOSIT:'無卡存款',BALANCE:'餘額',CASH:'現金',OTHER:'其他',ACTIVE:'啟用'};
/** 資料庫代碼轉中文；沒有對照的原樣顯示 */
export const zh=(code:string)=>L[code]||code;
