#pragma once
#include "rag.hpp"
#include <chrono>
#include <mutex>
#include <thread>

#ifdef _WIN32
#include <windows.h>

class OllamaStarter {
    std::mutex mutex_;
    HANDLE process_ = nullptr;

    void launch() {
        wchar_t localAppData[32768];
        DWORD size = GetEnvironmentVariableW(L"LOCALAPPDATA", localAppData, 32768);
        if (!size || size >= 32768)
            throw ModelError("Cannot locate Ollama. Open Ollama from the Windows Start menu.");
        std::wstring executable = std::wstring(localAppData) + L"\\Programs\\Ollama\\ollama.exe";
        if (GetFileAttributesW(executable.c_str()) == INVALID_FILE_ATTRIBUTES)
            throw ModelError("Ollama was not found in its usual Windows location. Open Ollama from the Start menu.");

        // Pin the child to the loopback address used by the engine.
        auto *inherited = GetEnvironmentStringsW();
        if (!inherited)
            throw ModelError("Cannot prepare the environment for Ollama.");
        std::vector<std::wstring> entries;
        for (auto *entry = inherited; *entry; entry += std::wcslen(entry) + 1) {
            if (_wcsnicmp(entry, L"OLLAMA_HOST=", 12) != 0)
                entries.emplace_back(entry);
        }
        FreeEnvironmentStringsW(inherited);
        entries.emplace_back(L"OLLAMA_HOST=127.0.0.1:11434");
        std::sort(entries.begin(), entries.end(), [](const auto &a, const auto &b) {
            return _wcsicmp(a.c_str(), b.c_str()) < 0;
        });
        std::vector<wchar_t> environment;
        for (const auto &entry : entries)
            environment.insert(environment.end(), entry.c_str(), entry.c_str() + entry.size() + 1);
        environment.push_back(L'\0');

        std::wstring command = L"\"" + executable + L"\" serve";
        STARTUPINFOW startup{};
        startup.cb = sizeof(startup);
        PROCESS_INFORMATION child{};
        if (!CreateProcessW(executable.c_str(), command.data(), nullptr, nullptr, FALSE,
                            CREATE_NO_WINDOW | CREATE_UNICODE_ENVIRONMENT, environment.data(),
                            nullptr, &startup, &child))
            throw ModelError("Could not start Ollama. Try opening it from the Windows Start menu.");
        CloseHandle(child.hThread);
        process_ = child.hProcess;
    }

  public:
    ~OllamaStarter() {
        if (process_)
            CloseHandle(process_);
    }

    void start(const Ollama &model) {
        std::lock_guard<std::mutex> guard(mutex_);
        if (model.online())
            return;
        if (process_ && WaitForSingleObject(process_, 0) == WAIT_OBJECT_0) {
            CloseHandle(process_);
            process_ = nullptr;
        }
        if (!process_)
            launch();
        auto deadline = std::chrono::steady_clock::now() + std::chrono::seconds(12);
        do {
            if (model.online())
                return;
            std::this_thread::sleep_for(std::chrono::milliseconds(400));
        } while (std::chrono::steady_clock::now() < deadline);
        throw ModelError("Ollama did not respond after startup. Check Ollama or try again.");
    }
};
#endif
