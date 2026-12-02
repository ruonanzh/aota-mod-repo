// macOS GDPatch regression. Run in an empty disposable directory.
// The normal libc fopen path matches Godot's save writer. The named Darwin
// entry below lets the fixture also request explicit private and group modes.
#include <mach-o/dyld.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>
#include <fcntl.h>
#include <stdio.h>
#include <sys/stat.h>
#include <unistd.h>

extern int open_nocancel(const char *, int, ...) __asm__("_open$NOCANCEL");

static int check_mode(const char *path, mode_t expected) {
    struct stat st;
    if (stat(path, &st) != 0) { perror(path); return 1; }
    mode_t actual = st.st_mode & 07777;
    printf("%s: expected %04o, got %04o\n", path, (unsigned)expected, (unsigned)actual);
    return actual != expected;
}

static int check_create(const char *name, int requested, mode_t expected) {
    int fd = open_nocancel(name, O_CREAT | O_EXCL | O_WRONLY, requested);
    if (fd < 0) { perror(name); return 1; }
    close(fd);
    return check_mode(name, expected);
}

int main(void) {
    const char *expected_image = getenv("AOTA_EXPECT_LOADER");
    if (expected_image) {
        struct stat target, image;
        if (stat(expected_image, &target) != 0) return 2;
        int found = 0;
        for (uint32_t i = 0; i < _dyld_image_count(); ++i) {
            const char *file = _dyld_get_image_name(i);
            if (file && stat(file, &image) == 0
                && image.st_dev == target.st_dev && image.st_ino == target.st_ino) {
                found = 1;
                break;
            }
        }
        if (!found) { fputs("Bundled loader was not loaded.\n", stderr); return 2; }
    }
    int failures = 0;
    umask(0022);
    FILE *f = fopen("new-run.save", "wx");
    if (f == NULL) { perror("new-run.save"); return 2; }
    if (fputs("new run\n", f) < 0 || fclose(f) != 0) return 2;
    failures += check_mode("new-run.save", 0644);
    failures += check_create("private.save", 0600, 0600);
    failures += check_create("read-only.save", 0400, 0400);
    failures += check_create("restricted.save", 0000, 0000);
    umask(0027);
    failures += check_create("group.save", 0666, 0640);
    int fd = open_nocancel("new-run.save", O_RDONLY);
    char buf[8];
    if (fd < 0 || read(fd, buf, sizeof(buf)) != 8 || memcmp(buf, "new run\n", 8) != 0) { perror("read new run"); ++failures; }
    if (fd >= 0) close(fd);
    // O_CREAT on an existing file must preserve its current permission bits.
    fd = open_nocancel("private.save", O_CREAT | O_WRONLY, 0777);
    if (fd < 0) { perror("reopen private save"); ++failures; }
    else close(fd);
    failures += check_mode("private.save", 0600);
    return failures ? 1 : 0;
}
