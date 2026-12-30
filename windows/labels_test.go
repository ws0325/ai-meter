package main

import "testing"

func TestLocales(t *testing.T) {
	for _, tc := range []struct {
		id                   uintptr
		language, unit, mode string
	}{{0x0409, "en", "12B", "Used"}, {0x0804, "zh-Hans", "120亿", "已用"}, {0x0411, "ja", "120億", "使用済み"}, {0x0412, "ko", "120억", "사용"}} {
		if err := loadLabels("../i18n", tc.id); err != nil {
			t.Fatal(err)
		}
		if systemLanguage != tc.language || compact(12000000000) != tc.unit || tr("已用") != tc.mode {
			t.Fatalf("wrong %s locale: %s %s", tc.language, compact(12000000000), tr("已用"))
		}
	}
	selectLanguage("en")
	if compact(999999) != "1M" || tr("{0} 分钟", 15) != "15 min" {
		t.Fatal("English number rounding / placeholders")
	}
	selectLanguage("auto")
	if compact(1000000000000) != "1조" {
		t.Fatal("System default")
	}
}

func TestQuotaWinkTray(t *testing.T) {
	if err := loadLabels("../i18n", 0x0409); err != nil {
		t.Fatal(err)
	}
	defer selectLanguage("auto")
	for _, tc := range []struct{ lang, open, quit string }{
		{"zh-Hans", "打开 QuotaWink", "退出 QuotaWink"},
		{"en", "Open QuotaWink", "Quit QuotaWink"},
		{"ja", "QuotaWink を開く", "QuotaWink を終了"},
		{"ko", "QuotaWink 열기", "QuotaWink 종료"},
	} {
		selectLanguage(tc.lang)
		if tr("打开 QuotaWink") != tc.open || tr("退出 QuotaWink") != tc.quit {
			t.Fatalf("%s tray labels must match the desktop name", tc.lang)
		}
	}
}
