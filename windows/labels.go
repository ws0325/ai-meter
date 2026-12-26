// Desktop-only labels use the same catalog as the dashboard. Values received
// from the service retain their wire representation when the language changes.
package main

import (
	"encoding/json"
	"fmt"
	"math"
	"os"
	"path/filepath"
	"strings"
	"sync/atomic"
)

var selectedLanguage atomic.Int32
var systemLanguage = "en"
var translations = map[string][3]string{}

func osLanguage(langID uintptr) string {
	switch langID & 0x3ff {
	case 4:
		return "zh-Hans"
	case 17:
		return "ja"
	case 18:
		return "ko"
	default:
		return "en"
	}
}
func loadLabels(root string, langID uintptr) error {
	data, err := os.ReadFile(filepath.Join(root, "catalog.json"))
	if err != nil {
		return err
	}
	if err = json.Unmarshal(data, &translations); err != nil {
		return err
	}
	systemLanguage = osLanguage(langID)
	selectLanguage("auto")
	return nil
}
func selectLanguage(lang string) bool {
	if lang == "auto" || lang == "" {
		lang = systemLanguage
	}
	code := int32(1)
	switch lang {
	case "zh-Hans":
		code = 0
	case "ja":
		code = 2
	case "ko":
		code = 3
	}
	return selectedLanguage.Swap(code) != code
}
func tr(key string, params ...any) string {
	language := selectedLanguage.Load()
	text := key
	if vals, ok := translations[key]; language > 0 && ok {
		text = vals[language-1]
	}
	for i, param := range params {
		text = strings.ReplaceAll(text, fmt.Sprintf("{%d}", i), fmt.Sprint(param))
	}
	return text
}
func compact(n int64) string {
	lang := selectedLanguage.Load()
	base := 10000.0
	if lang == 1 {
		base = 1000
	}
	suffix := [4][]string{{"", "万", "亿", "万亿"}, {"", "K", "M", "B", "T"}, {"", "万", "億", "兆"}, {"", "만", "억", "조"}}[lang]
	if float64(n) < base {
		return fmt.Sprint(n)
	}
	scale := 1
	unit := base
	for scale < len(suffix)-1 && float64(n) >= unit*base {
		scale++
		unit *= base
	}
	value := math.Round(float64(n)/unit*100) / 100
	if value >= base && scale < len(suffix)-1 {
		scale++
		value = 1
	}
	return strings.TrimRight(strings.TrimRight(fmt.Sprintf("%.2f", value), "0"), ".") + suffix[scale]
}
