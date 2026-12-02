// Test processes only. Convert native faults into logged failures before OS crash UI.
#include <signal.h>
#include <unistd.h>

static unsigned char alternate_stack[64 * 1024];

static void crash_exit(int signal_number) {
    switch (signal_number) {
        case SIGSEGV: (void)write(2, "NATIVE_FAIL SIGSEGV\n", sizeof("NATIVE_FAIL SIGSEGV\n")-1); break;
        case SIGBUS:  (void)write(2, "NATIVE_FAIL SIGBUS\n",  sizeof("NATIVE_FAIL SIGBUS\n")-1); break;
        case SIGABRT: (void)write(2, "NATIVE_FAIL SIGABRT\n", sizeof("NATIVE_FAIL SIGABRT\n")-1); break;
        case SIGILL:  (void)write(2, "NATIVE_FAIL SIGILL\n",  sizeof("NATIVE_FAIL SIGILL\n")-1); break;
        case SIGFPE:  (void)write(2, "NATIVE_FAIL SIGFPE\n",  sizeof("NATIVE_FAIL SIGFPE\n")-1); break;
        case SIGTRAP: (void)write(2, "NATIVE_FAIL SIGTRAP\n", sizeof("NATIVE_FAIL SIGTRAP\n")-1); break;
    }
    _exit(128 + signal_number);
}

__attribute__((constructor)) static void install_test_handler(void) {
    stack_t stack = {.ss_sp = alternate_stack, .ss_size = sizeof(alternate_stack)};
    struct sigaction action = {.sa_handler = crash_exit, .sa_flags = SA_ONSTACK};
    const int signals[] = {SIGSEGV, SIGBUS, SIGABRT, SIGILL, SIGFPE, SIGTRAP};
    if (sigaltstack(&stack, NULL) < 0 || sigemptyset(&action.sa_mask) < 0) _exit(125);
    for (unsigned i = 0; i < sizeof(signals)/sizeof(signals[0]); ++i) {
        if (sigaction(signals[i], &action, NULL) < 0) _exit(125);
    }
    (void)write(2, "QUIET_CHECK armed\n", sizeof("QUIET_CHECK armed\n")-1);
}
