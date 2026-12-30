#ifndef _GNU_SOURCE
#define _GNU_SOURCE
#endif

#include <errno.h>
#include <pthread.h>
#include <pwd.h>
#include <sched.h>
#include <spawn.h>
#include <stdint.h>
#include <sys/types.h>
#include <unistd.h>

#define WEAK __attribute__((weak))

WEAK pid_t fork(void)
{
    errno = ENOSYS;
    return -1;
}

WEAK int execve(const char *path, char *const argv[], char *const envp[])
{
    (void) path;
    (void) argv;
    (void) envp;
    errno = ENOSYS;
    return -1;
}

WEAK int posix_spawn(pid_t *pid, const char *path,
                     const posix_spawn_file_actions_t *file_actions,
                     const posix_spawnattr_t *attributes,
                     char *const argv[], char *const envp[])
{
    (void) path;
    (void) file_actions;
    (void) attributes;
    (void) argv;
    (void) envp;
    if (pid) {
        *pid = -1;
    }
    return ENOSYS;
}

WEAK struct passwd *getpwuid(uid_t uid)
{
    (void) uid;
    errno = ENOSYS;
    return NULL;
}

WEAK int getpwuid_r(uid_t uid, struct passwd *pwd, char *buffer,
                    size_t buffer_size, struct passwd **result)
{
    (void) uid;
    (void) pwd;
    (void) buffer;
    (void) buffer_size;
    if (result) {
        *result = NULL;
    }
    return ENOSYS;
}

WEAK int getpwnam_r(const char *name, struct passwd *pwd, char *buffer,
                    size_t buffer_size, struct passwd **result)
{
    (void) name;
    (void) pwd;
    (void) buffer;
    (void) buffer_size;
    if (result) {
        *result = NULL;
    }
    return ENOSYS;
}

WEAK int pthread_getaffinity_np(pthread_t thread, size_t set_size,
                                cpu_set_t *set)
{
    (void) thread;
    (void) set_size;
    (void) set;
    return ENOSYS;
}

WEAK int __sched_cpucount(size_t set_size, const cpu_set_t *set)
{
    const unsigned char *bits = (const unsigned char *) set;
    int count = 0;
    for (size_t i = 0; set && i < set_size; ++i) {
        unsigned char byte = bits[i];
        while (byte) {
            count += byte & 1;
            byte >>= 1;
        }
    }
    return count;
}

WEAK int __syscall_getppid(void)
{
    return 1;
}

WEAK int __syscall_prlimit64(int pid, int resource, intptr_t new_limit,
                             intptr_t old_limit)
{
    (void) pid;
    (void) resource;
    (void) new_limit;
    (void) old_limit;
    return -ENOSYS;
}

WEAK int __syscall_wait4(int pid, intptr_t status, int options,
                         intptr_t usage)
{
    (void) pid;
    (void) status;
    (void) options;
    (void) usage;
    return -ENOSYS;
}
