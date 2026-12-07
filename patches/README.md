# patches

这里放对上游 PhotoPrism 的改动，一个补丁一件事，命名带简短说明。
补丁可从 `upstream/` 子模块生成，例如：

```sh
cd upstream
git diff > ../patches/0001-description.patch
```

当前迁移没有改写上游源码；适配全部在项目自己的 `src/`、`public/`
和 `scripts/` 里。后续如果需要改上游，先在这里放补丁，再在 `README.md`
的“改了什么”里对应说明。
