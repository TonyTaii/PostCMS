fn main() {
    println!("cargo:rerun-if-changed=assets/icon.ico");
    #[cfg(windows)]
    {
        let mut res = winresource::WindowsResource::new();
        res.set_icon("assets/icon.ico");
        res.set("ProductName", "StaticPress");
        res.set("FileDescription", "StaticPress - WordPress to Static Site Converter");
        if let Err(err) = res.compile() {
            println!("cargo:warning=Could not embed Windows ICO resource: {err}");
        }
    }
}
