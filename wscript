#
# This file is the default set of rules to compile a Pebble application.
#
# Feel free to customize this to your needs.
#
import os.path

top = '.'
out = 'build'


def options(ctx):
    ctx.load('pebble_sdk')


def configure(ctx):
    """
    This method is used to configure your build. ctx.load(`pebble_sdk`) automatically configures
    a build for each valid platform in `targetPlatforms`. Platform-specific configuration: add your
    change after calling ctx.load('pebble_sdk') and make sure to set the correct environment first.
    Universal configuration: add your change prior to calling ctx.load('pebble_sdk').
    """
    # The SDK's configure validates that the plugin script named in package.json exists, and
    # configure runs before build(): on a clean checkout plugin.js (gitignored, generated) must
    # already be there, so compile + bundle here as well.
    compile_typescript(ctx)
    ctx.load('pebble_sdk')


def build(ctx):
    compile_typescript(ctx)
    ctx.load('pebble_sdk')

    build_worker = os.path.exists('worker_src')
    binaries = []

    cached_env = ctx.env
    for platform in ctx.env.TARGET_PLATFORMS:
        ctx.env = ctx.all_envs[platform]
        ctx.set_group(ctx.env.PLATFORM_NAME)
        app_elf = '{}/pebble-app.elf'.format(ctx.env.BUILD_DIR)
        defines = ['USE_FAKE_TIME'] if os.environ.get('FAKE_TIME') else []
        if os.environ.get('SCREENSHOT_FIXTURES'):
            defines.append('SCREENSHOT_FIXTURES')  # seed demo data for appstore screenshots
        if os.environ.get('TEST_HOOKS'):
            defines.append('TEST_HOOKS')  # emulator test-hook AppMessages (src/c/test_hooks.c)
        if os.environ.get('ROTATION_FAKE_SECONDS'):
            defines.append('ROTATION_FAKE_SECONDS=' + os.environ['ROTATION_FAKE_SECONDS'])  # pin rotating-slot members (scripts/screenshots.sh)
        ctx.pbl_build(source=ctx.path.ant_glob('src/c/**/*.c'), target=app_elf, bin_type='app', defines=defines)

        if build_worker:
            worker_elf = '{}/pebble-worker.elf'.format(ctx.env.BUILD_DIR)
            binaries.append({'platform': platform, 'app_elf': app_elf, 'worker_elf': worker_elf})
            ctx.pbl_build(source=ctx.path.ant_glob('worker_src/c/**/*.c'),
                          target=worker_elf,
                          bin_type='worker')
        else:
            binaries.append({'platform': platform, 'app_elf': app_elf})
    ctx.env = cached_env

    ctx.set_group('bundle')
    ctx.pbl_bundle(binaries=binaries,
                   js=ctx.path.ant_glob(['src/pkjs/**/*.js',
                                         'src/pkjs/**/*.json',
                                         'src/common/**/*.js'],
                                        excl=['src/pkjs/plugin/**']),   # the plugin is bundled separately into plugin.js
                   js_entry_file='src/pkjs/index.js')


def compile_typescript(ctx):
    """Compile the phone-side TypeScript (`src/ts/*.ts`) to CommonJS JS in
    `src/pkjs/` *before* the SDK bundles `src/pkjs/**/*.js`.

    The PKJS source lives in `src/ts/` as modern TypeScript; tsc (pinned to 6.x
    in devDependencies, config in `tsconfig.json`) emits ES5/CommonJS 1:1 into
    `src/pkjs/`, which the Pebble SDK's webpack pass then bundles exactly as it
    would hand-written JS. The generated `src/pkjs/*.js` are gitignored — this
    hook regenerates them on every build, so a clean checkout still bundles
    correctly. A type error aborts the build (tsc has noEmitOnError).
    """
    import subprocess, os
    root = ctx.path.abspath()
    if not os.path.isdir(os.path.join(root, 'src', 'ts')):
        return
    tsc = os.path.join(root, 'node_modules', '.bin', 'tsc')
    cmd = [tsc] if os.path.exists(tsc) else ['npx', 'tsc']
    from waflib import Logs
    Logs.pprint('CYAN', 'Compiling TypeScript (src/ts -> src/pkjs)')
    try:
        subprocess.run(cmd, cwd=root, check=True)
    except subprocess.CalledProcessError:
        ctx.fatal('TypeScript compilation failed')
    bundle_plugin(ctx, root)


def bundle_plugin(ctx, root):
    """Bundle Aika's own phone plugin (src/pkjs/plugin/index.js, tsc's ES5 output of
    src/ts/plugin/) into the root `plugin.js` that package.json's `pebble.plugin.script` names;
    the SDK puts it into the pbw. Same step as `npm run build:plugin` (esbuild, gitignored output)."""
    import subprocess, os
    entry = os.path.join(root, 'src', 'pkjs', 'plugin', 'index.js')
    if not os.path.exists(entry):
        return
    esbuild = os.path.join(root, 'node_modules', '.bin', 'esbuild')
    cmd = [esbuild] if os.path.exists(esbuild) else ['npx', 'esbuild']
    cmd += [entry, '--bundle', '--format=iife', '--target=es5', '--outfile=' + os.path.join(root, 'plugin.js')]
    from waflib import Logs
    Logs.pprint('CYAN', 'Bundling the Aika plugin (plugin.js)')
    try:
        subprocess.run(cmd, cwd=root, check=True)
    except subprocess.CalledProcessError:
        ctx.fatal('Bundling plugin.js failed')
