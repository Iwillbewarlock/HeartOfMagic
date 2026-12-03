#include "Common.h"
#include "PathText.h"
#include "FileUtils.h"

#include <algorithm>
#include <fstream>
#include <iterator>
#include <vector>
#include <nlohmann/json.hpp>

#include "uimanager/UIManagerInternal.h"

// =============================================================================
// PANEL LANGUAGE FILE
// =============================================================================
//
// The panel has to know its language before it draws anything, but the saved
// settings only reach it a moment later, and PrismaUI does not keep the page's
// localStorage between game sessions. So every start drew in lang/locale.js's
// language and then switched: everything marked data-i18n changed, while text
// scripts had already built stayed in the first language.
//
// The choice is therefore also written as a one-line script that index.html
// loads ahead of i18n.js. It lives in the panel's own lang folder because the
// page can only read files under its view; under Mod Organizer the write lands
// in overwrite, so a mod update does not reset it.
//
// While the panel's view exists the game holds the file (it loaded it), and
// replacing it fails ("Access is denied") - on every settings save, so a
// language changed in game never reached it and the next start drew in the old
// one first. The file is only read when the view is made, so it is brought in
// line with the saved settings just before that (WritePanelLocaleFromSavedConfig,
// UIManager::Initialize); a save that cannot write it tries once per content,
// not on every save.

namespace
{
    constexpr const char* kPanelLangFolder = "Data/PrismaUI/views/SpellLearning/SpellLearningPanel/lang";
    constexpr const char* kPanelUserLocaleFile = "user_locale.js";
    // The shipped default language (lang/locale.js: window._i18nLocale = 'en';)
    constexpr const char* kPanelDefaultLocaleFile = "locale.js";
    constexpr const char* kDefaultLocaleVar = "_i18nLocale";
    constexpr const char* kFallbackLocale = "en";
    constexpr std::size_t kMaxLocaleCodeLength = 16;

    // Only what lang/*.js file names use ("ko", "pt-br", "zh-cn"): the code is
    // written inside a JS string, so nothing else may reach the file
    bool IsLocaleCode(const std::string& code)
    {
        if (code.size() > kMaxLocaleCodeLength) return false;
        for (char c : code) {
            bool ok = (c >= 'a' && c <= 'z') || (c >= '0' && c <= '9') || c == '-';
            if (!ok) return false;
        }
        return true;
    }

    std::string ReadWholeFile(const std::filesystem::path& path)
    {
        std::ifstream file(path, std::ios::binary);
        if (!file.is_open()) return {};
        return std::string(std::istreambuf_iterator<char>(file), std::istreambuf_iterator<char>());
    }

    // Resolves a panel subdirectory relative to SkyrimSE.exe first, falling back to CWD.
    std::filesystem::path ResolvePanelSubDir(const char* relPath)
    {
        std::error_code ec;
        wchar_t exe[MAX_PATH] = {};
        if (::GetModuleFileNameW(nullptr, exe, MAX_PATH) > 0) {
            const auto fromExe = std::filesystem::path(exe).parent_path() / relPath;
            if (std::filesystem::is_directory(fromExe, ec)) return fromExe;
        }
        const auto rel = std::filesystem::path(relPath);
        if (std::filesystem::is_directory(rel, ec)) return rel;
        return {};
    }

    std::filesystem::path ResolvePanelLangDir()
    {
        return ResolvePanelSubDir(kPanelLangFolder);
    }

    // Serializes all user_locale.js writes (game thread + config save worker) and guards
    // view-active / last-failed state so concurrent saves never race on user_locale.js.tmp.
    std::mutex g_localeWriteMutex;
    std::string g_failedLocaleContent;
    bool g_panelViewActive = false;
}

void SetPanelViewActive(bool active)
{
    std::lock_guard<std::mutex> lock(g_localeWriteMutex);
    g_panelViewActive = active;
    if (!active) {
        g_failedLocaleContent.clear();
    }
}

void WritePanelLocale(const nlohmann::json& config)
{
    auto code = SafeJsonValue<std::string>(config, "language", "");
    if (!IsLocaleCode(code)) {
        logger::warn("UIManager: language '{}' is not a locale code - panel language file not written", code);
        return;
    }

    std::lock_guard<std::mutex> lock(g_localeWriteMutex);
    // While the panel view exists it already loaded user_locale.js (and holds the handle on Windows/USVFS).
    // Next session's WritePanelLocaleFromSavedConfig() updates the file before view creation.
    if (g_panelViewActive) return;

    const auto langDir = ResolvePanelLangDir();
    if (langDir.empty()) return;

    std::filesystem::path path = langDir / kPanelUserLocaleFile;
    std::error_code ec;
    bool exists = std::filesystem::exists(path, ec);
    // '' means "whatever locale.js says": with no file that is already the case
    if (code.empty() && !exists) return;

    std::string content =
        std::string("// Written by SpellLearning.dll from Settings > UI Display > Language. Do not edit:\r\n"
                    "// it is rewritten whenever the settings are saved. '' = use lang/locale.js.\r\n"
                    "window._i18nUserLocale = '") + code + "';\r\n";

    if (exists && ReadWholeFile(path) == content) return;
    if (content == g_failedLocaleContent) return;

    if (FileUtils::WriteAtomically(path, content, false)) {
        g_failedLocaleContent.clear();
        logger::info("UIManager: panel language file set to '{}'", code);
    } else {
        g_failedLocaleContent = content;
        logger::warn("UIManager: could not write {} (the panel holds it) - written before the panel opens next time",
                     PathText::Utf8(path));
    }
}

void WritePanelLocaleFromSavedConfig()
{
    std::error_code ec;
    auto path = GetUnifiedConfigPath();
    if (!std::filesystem::exists(path, ec)) return;
    auto config = nlohmann::json::parse(ReadWholeFile(path), nullptr, false);
    if (config.is_discarded() || !config.is_object()) {
        logger::warn("UIManager: {} could not be read - panel language file left as it is", PathText::Utf8(path));
        return;
    }
    WritePanelLocale(config);
}

// =============================================================================
// THE PANEL'S LANGUAGE FOR C++ TEXT (HUD notifications, HudNotify.h)
// =============================================================================

namespace
{
    // window._i18nLocale = 'ko'; -> "ko" ('' when the file or the line is not there)
    std::string ReadDefaultLocale()
    {
        const auto langDir = ResolvePanelLangDir();
        const auto path = langDir.empty() ? (std::filesystem::path(kPanelLangFolder) / kPanelDefaultLocaleFile)
                                          : (langDir / kPanelDefaultLocaleFile);
        auto text = ReadWholeFile(path);
        auto at = text.find(kDefaultLocaleVar);
        if (at == std::string::npos) return {};
        auto quote = text.find_first_of("'\"", at);
        if (quote == std::string::npos) return {};
        auto end = text.find(text[quote], quote + 1);
        if (end == std::string::npos) return {};
        auto code = text.substr(quote + 1, end - quote - 1);
        return IsLocaleCode(code) ? code : std::string{};
    }
}

std::string ResolvePanelLocale(const nlohmann::json& config)
{
    auto code = SafeJsonValue<std::string>(config, "language", "");
    if (code.empty() || !IsLocaleCode(code)) code = ReadDefaultLocale();
    return code.empty() ? std::string(kFallbackLocale) : code;
}

std::filesystem::path PanelLanguageFile(const std::string& localeCode)
{
    const auto langDir = ResolvePanelLangDir();
    if (!langDir.empty()) return langDir / (localeCode + ".json");
    return std::filesystem::path(kPanelLangFolder) / (localeCode + ".json");
}

// =============================================================================
// PANEL UI THEMES (read from disk for CSP-safe delivery to Magelight / PrismaUI)
// =============================================================================

namespace
{
    constexpr const char* kPanelThemesRelPath = "Data/PrismaUI/views/SpellLearning/SpellLearningPanel/themes";
    constexpr std::size_t kMaxThemeIdLength = 64;
    constexpr std::size_t kMaxThemesCount = 64;
    constexpr std::uintmax_t kMaxThemeFileBytes = 64 * 1024;

    bool IsSafeThemeId(const std::string& id)
    {
        if (id.empty() || id.size() > kMaxThemeIdLength) return false;
        for (char c : id) {
            const bool ok = (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') ||
                            (c >= '0' && c <= '9') || c == '-' || c == '_';
            if (!ok) return false;
        }
        return true;
    }

    std::string LowerAscii(const std::string& s)
    {
        std::string out = s;
        for (char& c : out) {
            if (c >= 'A' && c <= 'Z') c = static_cast<char>(c - 'A' + 'a');
        }
        return out;
    }

    bool IsSafePathSegment(std::string_view seg)
    {
        if (seg.empty() || seg == "." || seg == "..") return false;
        for (char c : seg) {
            const bool ok = (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') ||
                            (c >= '0' && c <= '9') || c == '-' || c == '_' || c == '.';
            if (!ok) return false;
        }
        return true;
    }

    // Validate theme cssFile with strict segment allowlist (blocks %2e%2e URL-encoded traversal,
    // protocols, backslashes, and arbitrary '..'). Built-in skyrim uses "../styles-skyrim.css";
    // user themes live under themes/<segments>.css.
    bool IsSafeThemeCssFile(const std::string& css)
    {
        if (css.empty() || css.size() > 128) return false;
        if (css.size() < 4 || LowerAscii(css.substr(css.size() - 4)) != ".css") return false;
        std::string_view rest = css;
        if (rest.starts_with("../")) {
            rest.remove_prefix(3);
            return rest.find('/') == std::string_view::npos && IsSafePathSegment(rest);
        }
        std::size_t pos = 0;
        while (pos < rest.size()) {
            const std::size_t slash = rest.find('/', pos);
            const std::string_view seg = (slash == std::string_view::npos) ? rest.substr(pos) : rest.substr(pos, slash - pos);
            if (!IsSafePathSegment(seg)) return false;
            if (slash == std::string_view::npos) break;
            pos = slash + 1;
            if (pos == rest.size()) return false; // trailing slash
        }
        return true;
    }

    std::filesystem::path ResolvePanelThemesDir()
    {
        return ResolvePanelSubDir(kPanelThemesRelPath);
    }

    std::string ReadCappedFile(const std::filesystem::path& path)
    {
        std::error_code ec;
        const auto sz = std::filesystem::file_size(path, ec);
        if (ec || sz == 0 || sz > kMaxThemeFileBytes) return {};
        return ReadWholeFile(path);
    }

    // Cached once per game session so JS OnLoadThemes never stalls render/page threads on disk I/O
    std::mutex g_themesCacheMutex;
    bool g_themesCached = false;
    std::string g_themesCacheJson;
}

std::string ReadPanelThemesJson()
{
    {
        std::lock_guard<std::mutex> lock(g_themesCacheMutex);
        if (g_themesCached) return g_themesCacheJson;
    }

    nlohmann::json result = nlohmann::json::array();
    const auto dir = ResolvePanelThemesDir();
    if (dir.empty()) return result.dump();

    const std::string manifestText = ReadCappedFile(dir / "manifest.json");
    if (manifestText.empty()) return result.dump();

    const auto manifest = nlohmann::json::parse(manifestText, nullptr, false);
    if (manifest.is_discarded() || !manifest.is_object() ||
        !manifest.contains("themes") || !manifest["themes"].is_array()) {
        logger::warn("UIManager: themes/manifest.json is missing a valid 'themes' array");
        return result.dump();
    }

    std::vector<std::string> seenLower;
    for (const auto& entry : manifest["themes"]) {
        if (result.size() >= kMaxThemesCount) break;
        if (!entry.is_string()) continue;
        const std::string id = entry.get<std::string>();
        if (!IsSafeThemeId(id)) {
            logger::warn("UIManager: skipped unsafe theme id '{}' in manifest.json", id);
            continue;
        }
        const std::string lowered = LowerAscii(id);
        if (std::find(seenLower.begin(), seenLower.end(), lowered) != seenLower.end()) continue;
        seenLower.push_back(lowered);

        const std::string themeText = ReadCappedFile(dir / (id + ".json"));
        if (themeText.empty()) continue;
        const auto themeJson = nlohmann::json::parse(themeText, nullptr, false);
        if (themeJson.is_discarded() || !themeJson.is_object()) {
            logger::warn("UIManager: themes/{}.json could not be parsed", id);
            continue;
        }
        const std::string declaredId = SafeJsonValue<std::string>(themeJson, "id", "");
        if (!IsSafeThemeId(declaredId) || LowerAscii(declaredId) != lowered) {
            logger::warn("UIManager: themes/{}.json id '{}' does not match manifest entry", id, declaredId);
            continue;
        }
        const std::string cssFile = SafeJsonValue<std::string>(themeJson, "cssFile", declaredId + ".css");
        if (!IsSafeThemeCssFile(cssFile)) {
            logger::warn("UIManager: themes/{}.json has unsafe cssFile '{}'", id, cssFile);
            continue;
        }
        nlohmann::json clean = nlohmann::json::object();
        clean["id"] = declaredId;
        clean["name"] = SafeJsonValue<std::string>(themeJson, "name", declaredId);
        clean["description"] = SafeJsonValue<std::string>(themeJson, "description", "");
        clean["author"] = SafeJsonValue<std::string>(themeJson, "author", "");
        clean["version"] = SafeJsonValue<std::string>(themeJson, "version", "1.0");
        clean["cssFile"] = cssFile;
        result.push_back(std::move(clean));
    }
    std::string dumped = result.dump();
    {
        std::lock_guard<std::mutex> lock(g_themesCacheMutex);
        g_themesCacheJson = dumped;
        g_themesCached = true;
    }
    return dumped;
}
