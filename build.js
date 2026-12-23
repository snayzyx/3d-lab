import * as esbuild from 'esbuild'
import { glsl } from "esbuild-plugin-glsl";
import { createRequire } from "module";
import commandLineArgs from 'command-line-args'
import path from 'path';
import { writeFileSync } from 'fs';
import fs from 'node:fs';
import { spawn } from 'child_process';
import vuePlugin from 'esbuild-vue/src/index.js';
const require = createRequire(import.meta.url);
const pkg = require("./package.json");

const options = commandLineArgs([
    {name: 'watch', type: Boolean},
    {name: 'launch', type: Boolean},
    {name: 'analyze', type: Boolean},
])

function conditionalImportPlugin(name, config) {
    return {
        name: 'conditional-import-plugin-'+name,
        /**
         * @param {esbuild.PluginBuild} build 
         */
        setup(build) {
            build.onResolve({ filter: config.filter }, args => {
                return { path: path.join( import.meta.dirname, 'node_modules', path.dirname(args.path), config.file) };
            });
        }
    };
};
function createJsonPlugin(ext_suffix, namespace) {
    return {
        name: `${namespace}-plugin`,
        setup(build) {
            // Intercept import paths with the specified extension
            build.onResolve({ filter: new RegExp(`${ext_suffix}$`) }, args => ({
                path: path.join(
                    args.resolveDir,
                    args.path
                ),
                namespace: `${namespace}-ns`,
            }))

            // Load paths tagged with the specified namespace and treat them as JSON
            build.onLoad({ filter: /.*/, namespace: `${namespace}-ns` }, async (args) => {
                // Read the content of the file
                const content = await fs.promises.readFile(args.path, 'utf8');

                // Return the content as JSON
                return {
                    contents: content,
                    loader: 'json',
                }
            })
        }
    };
};

/** 3D-Lab: `import text from './file.js?worker'` gives a whole script as text, to run it in its own worker */
const workerTextPlugin = {
    name: 'worker-text',
    setup(build) {
        build.onResolve({ filter: /\?worker$/ }, args => ({
            path: path.join(args.resolveDir, args.path.replace(/\?worker$/, '')),
            namespace: 'worker-text',
        }));
        build.onLoad({ filter: /.*/, namespace: 'worker-text' }, async args => {
            const result = await esbuild.build({ entryPoints: [args.path], bundle: true, write: false, format: 'iife', target: 'es2022', minify, metafile: true });
            return { contents: result.outputFiles[0].text, loader: 'text', watchFiles: Object.keys(result.metafile.inputs).map(file => path.resolve(file)) };
        });
    }
};

let electron_process = null;
function createElectronPlugin() {
    if (!options.launch) return null;
    return {
        name: 'electron-launcher',
        setup(build) {
            build.onEnd((result) => {
                if (result.errors.length > 0) return;

                if (!electron_process) {
                    electron_process = spawn('electron', ['.', '--remote-debugging-port=9223'], {
                        stdio: 'inherit',
                        shell: true,
                    });
                    
                    electron_process.on('close', () => process.exit(0));
                }
            });
        }
    }
}

const dev_mode = options.watch;
const minify = !dev_mode;

/**
 * @type {esbuild.BuildOptions} BuildOptions
 */
const config = {
    entryPoints: ['./js/main.js'],
    define: {
        isApp: 'true', // 3D-Lab: only the desktop app is left; plugins still ask
        appVersion: `"${pkg.version}"`,
    },
    platform: 'node',
    target: 'es2020',
    format: 'esm',
    bundle: true,
    minify,
    outfile: './dist/bundle.js',
    mainFields: ['module', 'main'],
    logLevel: 'info',
    logOverride: {
        'commonjs-variable-in-esm': 'silent'
    },
    external: [
        'electron',
    ],
    loader: {
        '.bbtheme': 'text',
        '.png': 'dataurl'
    },
    plugins: [
        conditionalImportPlugin('vue', {
            filter: /vue.js/,
            file: dev_mode ? 'vue.js' : 'vue.min.js',
        }),
        createJsonPlugin('.bbkeymap', 'bbkeymap'),
        workerTextPlugin,
        vuePlugin(),
        glsl({
            minify
        }),
        createElectronPlugin()
    ].filter(plugin => plugin != null),
    sourcemap: true,
}

if (options.watch) {
    let ctx = await esbuild.context(config);
    await ctx.watch({});
} else {
    if (options.analyze) config.metafile = true;
    let result = await esbuild.build(config);
    if (options.analyze) {
        writeFileSync('./dist/esbuild-metafile.json', JSON.stringify(result.metafile))
    }
}
