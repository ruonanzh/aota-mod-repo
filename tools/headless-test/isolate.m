#import <Foundation/Foundation.h>
#include <errno.h>
#include <limits.h>
#include <string.h>
#include <stdlib.h>
#include <sys/socket.h>
#include <unistd.h>

static int deny_socket(int domain __attribute__((unused)), int type __attribute__((unused)), int protocol __attribute__((unused))) {
    errno = EPERM;
    return -1;
}

static int deny_connect(int fd __attribute__((unused)), const struct sockaddr *address __attribute__((unused)), socklen_t length __attribute__((unused))) {
    errno = EPERM;
    return -1;
}

__attribute__((used)) static const struct {
    const void *replacement;
    const void *original;
} network_guards[] __attribute__((section("__DATA,__interpose"))) = {
    { (const void *)deny_connect, (const void *)connect },
    { (const void *)deny_socket, (const void *)socket },
};

static BOOL same_path(NSString *left, NSString *right) {
    char first[PATH_MAX];
    char second[PATH_MAX];
    return left && right &&
        realpath(left.fileSystemRepresentation, first) != NULL &&
        realpath(right.fileSystemRepresentation, second) != NULL &&
        strcmp(first, second) == 0;
}

__attribute__((constructor))
static void confirm_home(void) {
    @autoreleasepool {
        const char *value = getenv("AOTA_TEST_HOME");
        if (value == NULL)
            _exit(125);
        NSString *home = [NSString stringWithUTF8String:value];
        NSString *support = [home stringByAppendingPathComponent:@"Library/Application Support"];
        NSArray<NSString *> *observed = NSSearchPathForDirectoriesInDomains(NSApplicationSupportDirectory, NSUserDomainMask, YES);
        if (![home.stringByDeletingLastPathComponent.stringByDeletingLastPathComponent isEqualToString:@"/private/tmp"] ||
                ![home.stringByDeletingLastPathComponent.lastPathComponent hasPrefix:@"aota-headless-"] ||
                ![home.lastPathComponent isEqualToString:@"home"] ||
                !same_path(NSHomeDirectory(), home) ||
                !same_path(observed.firstObject, support)) {
            fprintf(stderr, "QA native home %s support %s\n", NSHomeDirectory().UTF8String, observed.firstObject.UTF8String);
            (void)write(2, "CHECK FAIL native home mismatch\n", sizeof("CHECK FAIL native home mismatch\n") - 1);
            _exit(125);
        }
        (void)write(2, "QA native home isolated\n", sizeof("QA native home isolated\n") - 1);
    }
}
