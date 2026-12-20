export function installMethods(target, sources) {
    for (const source of sources) {
        for (const [key, descriptor] of Object.entries(Object.getOwnPropertyDescriptors(source))) {
            Object.defineProperty(target, key, { ...descriptor, enumerable: false });
        }
    }
}
