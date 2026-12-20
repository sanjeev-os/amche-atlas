const pending = new Map();

export function loadScript(url, globalName) {
    if (globalName && window[globalName] !== undefined) return Promise.resolve(window[globalName]);
    if (pending.has(url)) return pending.get(url);
    const promise = new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = url;
        script.async = true;
        script.onload = () => {
            if (!globalName || window[globalName] !== undefined) resolve(globalName ? window[globalName] : undefined);
            else fail(new Error(`${url} loaded without defining ${globalName}`));
        };
        script.onerror = () => fail(new Error(`Failed to load ${url}`));
        function fail(error) {
            pending.delete(url);
            script.remove();
            reject(error);
        }
        document.head.appendChild(script);
    });
    pending.set(url, promise);
    return promise;
}
