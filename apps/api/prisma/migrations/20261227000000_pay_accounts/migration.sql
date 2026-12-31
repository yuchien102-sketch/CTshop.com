ALTER TABLE "ShopSetting" ADD COLUMN "payAccounts" JSONB NOT NULL DEFAULT '[]';
UPDATE "ShopSetting" SET "payAccounts" = jsonb_build_array(jsonb_build_object('type','BANK','bankName',"bankName",'bankCode',"bankCode",'account',"bankAccount",'holder',"bankHolder")) WHERE "bankAccount" <> '';
